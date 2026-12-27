// V7 的资料详情与课程查找下载固定内容版本，保留异常正文及释放测试。
import { readFile } from 'node:fs/promises';
import { openCourseResources } from './courseResources';
import { expect, test, type Page } from './isolatedTest';

const data = Buffer.from('课程讲义 v2\n第 1 章\n');
const file = {
    file_id: '43210000-0000-4000-8000-000000000001',
    filename: '课程 讲义+第二版.txt',
    title: '示例讲义',
    purpose: 'general',
    folder_id: null,
    description: null,
    category: null,
    version: 7,
    content_version: 2,
    media_type: 'application/octet-stream',
    size_bytes: data.length,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
};
const path = '**/api/auth/library/files/' + file['file_id'];
const empty = { items: [], next_offset: null };

async function openLookup(page: Page) {
    await openCourseResources(page);
    await page.getByRole('button', { name: '从资料库选取' }).click();
    const picker = page.getByRole('dialog');
    await picker.getByLabel('搜索资料名称').fill(file['title']);
    await picker.getByRole('checkbox', { name: file['title'] }).check();
    await picker.getByRole('button', { name: '关联所选资料' }).click();
    const area = page.locator('.course-resources');
    return { area, button: area.getByRole('link', { name: file['filename'] }) };
}

async function openDownload(page: Page, source: string, selected = file) {
    await page.route('**/api/auth/library/files?*', (route) =>
        route.fulfill({ json: { items: [selected], next_offset: null } }),
    );
    if (source === '课程查找') return openLookup(page);
    await page.route('**/api/auth/me', (route) =>
        route.fulfill({
            json: {
                id: 'admin',
                name: '资料管理员',
                role: 'super_admin',
                write_capabilities: { business_admin: true, library_file_write: true, library_folder_write: true },
            },
        }),
    );
    await page.route('**/api/auth/library/folders?*', (route) => route.fulfill({ json: empty }));
    await page.route(path, (route) => route.fulfill({ json: { ...selected, references: [], course_usages: [] } }));
    await page.goto('/documents');
    await page.getByRole('row').filter({ hasText: file.title }).getByText('详情').click();
    const area = page.getByRole('dialog', { name: '资料详情' });
    return { area, button: area.getByRole('button', { name: '下载文件' }) };
}
const failures = [
    ['资料详情', '等长错误页'],
    ['资料详情', '网络中断'],
    ['课程查找', '等长错误页'],
    ['资料详情', '截断内容'],
    ['课程查找', '截断内容'],
    ['资料详情', '空文件'],
    ['资料详情', '缺失附件头'],
    ['资料详情', '错版文件名'],
    ['资料详情', '部分响应'],
    ['课程查找', '网络中断'],
    ['资料详情', '版本不存在'],
];

for (const [source, failure] of failures) {
    test(source + '拒绝' + failure + '，手动恢复后只保存固定版本', async ({ page }) => {
        const downloads: string[] = [];
        const writes: string[] = [];
        const errors: string[] = [];
        let reads = 0;

        page.on('pageerror', (error) => errors.push(error.message));
        page.on('download', (download) => downloads.push(download.suggestedFilename()));
        page.on('request', (request) => {
            if (request.method() !== 'GET') writes.push(request.method() + ' ' + new URL(request.url()).pathname);
        });
        await page.route(path + '/content?*', (route) => {
            const params = new URL(route.request().url()).searchParams;

            expect(params.get('content_version')).toBe('2');
            expect(params.get('disposition') ?? 'download').toBe('download');
            const name = failure === '错版文件名' && !reads ? '最新版本.txt' : file['filename'];
            const headers = { 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(name) };
            const attachment = { headers, contentType: 'application/octet-stream', body: data };

            if (++reads === 1) {
                if (failure === '等长错误页') {
                    const body = Buffer.from('<p>Error</p>'.padEnd(data.length));

                    return route.fulfill({ headers, contentType: 'text/html', body });
                }
                if (failure === '网络中断') return route.abort('connectionreset');
                if (failure === '版本不存在') return route.fulfill({ status: 404, json: { detail: '找不到该文件' } });
                if (failure === '截断内容') return route.fulfill({ ...attachment, body: data.subarray(0, -1) });
                if (failure === '空文件') return route.fulfill({ ...attachment, body: Buffer.alloc(0) });
                if (failure === '缺失附件头') return route.fulfill({ ...attachment, headers: {} });
                if (failure === '部分响应') return route.fulfill({ ...attachment, status: 206 });
            }

            return route.fulfill(attachment);
        });
        const { area, button } = await openDownload(page, source);
        const feedback = area.getByRole('alert');

        await button.click();
        await expect.poll(async () => downloads.length || (await feedback.isVisible())).toBeTruthy();
        expect(downloads).toEqual([]);
        await expect(feedback).toBeVisible();
        if (failure === '网络中断') await expect(feedback).toContainText('下载中断');
        if (failure === '版本不存在') await expect(feedback).toContainText('404');
        expect(reads).toBe(1);
        const ready = page.waitForEvent('download');

        await button.click();
        const saved = await ready;

        expect(await readFile(await saved.path())).toEqual(data);
        await expect(feedback).toBeHidden();
        if (source === '课程查找')
            await expect(page.getByLabel('课程名称', { exact: true })).toHaveValue('未保存课程名');
        expect({ reads, downloads, writes, errors }).toEqual({
            reads: 2,
            downloads: [file['filename']],
            writes: [],
            errors: [],
        });
    });
}

// 在浏览器里真实消费第一段正文，再模拟下一段读取失败。后续请求恢复原始响应流。
test('正文中断时详情下载不保存半份文件，重试仍锁定原版', async ({ page }) => {
    const saved: string[] = [];
    let reads = 0;

    page.on('download', (download) => saved.push(download.suggestedFilename()));
    await page.route(path + '/content?*', (route) => {
        expect(new URL(route.request().url()).searchParams.get('content_version')).toBe('2');
        reads++;
        return route.fulfill({
            headers: { 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(file['filename']) },
            contentType: 'application/octet-stream',
            body: data,
        });
    });
    const { area, button } = await openDownload(page, '资料详情');

    await page.evaluate(() => {
        const original = window.fetch;

        window.fetch = async (...args) => {
            const response = await original(...args);

            if (!new URL(response.url).pathname.endsWith('/content')) return response;
            window.fetch = original;
            const stream = new ReadableStream({
                start(controller) {
                    controller.enqueue(new Uint8Array([1, 2, 3]));
                },
                pull(controller) {
                    controller.error(new TypeError('interrupted body'));
                },
            });

            await response.body?.cancel();
            return new Response(stream, response);
        };
    });
    await button.click();
    await expect(area.getByRole('alert')).toContainText('下载中断');
    expect({ saved, reads }).toEqual({ saved: [], reads: 1 });
    const ready = page.waitForEvent('download');

    await button.click();
    expect(await readFile(await (await ready).path())).toEqual(data);
    expect({ saved, reads }).toEqual({ saved: [file['filename']], reads: 2 });
    await expect(area.getByRole('alert')).toBeHidden();
});

async function openImageDetail(page: Page, failure?: string) {
    const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
    );
    const selected = { ...file, filename: '课程+插图.png', media_type: 'image/png', size_bytes: png.length };
    const reads: string[] = [];
    const writes: string[] = [];
    const downloads: string[] = [];

    page.on('download', (download) => downloads.push(download.suggestedFilename()));
    page.on('request', (request) => {
        if (request.method() !== 'GET') writes.push(request.method());
    });
    await page.route(path + '/content?*', (route) => {
        const params = new URL(route.request().url()).searchParams;

        expect(params.get('disposition')).toBe('preview');
        reads.push(String(params.get('content_version')));
        const firstFailure = reads.length === 1 ? failure : undefined;
        const name = firstFailure === '错版' ? 'other.png' : selected['filename'];
        const headers = { 'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(name) };
        const body = firstFailure === '等长损坏' ? Buffer.alloc(png.length) : png;

        return route.fulfill({ headers, contentType: 'image/png', body });
    });
    const { area: editor } = await openDownload(page, '资料详情', selected);
    const preview = editor.getByRole('button', { name: /刷新/ });
    const image = editor.getByRole('img', { name: file.title + ' 预览' });
    return { editor, preview, image, selected, reads, writes, downloads };
}

for (const failure of ['等长损坏', '错版']) {
    test('图片预览拒绝' + failure + '内容，详情刷新后恢复', async ({ page }) => {
        const { editor, preview, image, reads, writes, downloads } = await openImageDetail(page, failure);
        await expect(editor.getByRole('alert')).toContainText('预览');
        await expect(image).toHaveCount(0);
        expect(reads).toEqual(['2']);
        await preview.click();
        await expect(image).toHaveJSProperty('naturalWidth', 1);
        await expect(editor.getByRole('alert')).toBeHidden();
        expect({ reads, writes, downloads }).toEqual({ reads: ['2', '2'], writes: [], downloads: [] });
    });
}

async function leaveLibrary(page: Page) {
    // 在同一浏览器文档内触发路由切换，保留可观察的图片地址和网络请求。
    await page.evaluate(() => {
        history.pushState({}, '', '/login');
        dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByRole('dialog', { name: '资料详情' })).toHaveCount(0);
}

test('图片正文请求在途时离开资料库会取消读取', async ({ page }) => {
    const { preview, image, writes, downloads } = await openImageDetail(page);
    await expect(image).toHaveJSProperty('naturalWidth', 1);
    const pending = Promise.withResolvers<void>();
    const content = path + '/content?*';

    await page.route(content, async (route) => {
        await pending.promise;
        await route.fallback();
    });
    try {
        const requested = page.waitForRequest(content);

        await preview.click();
        const request = await requested;
        const params = new URL(request.url()).searchParams;

        expect(request.method()).toBe('GET');
        expect(params.get('disposition')).toBe('preview');
        expect(params.get('content_version')).toBe('2');
        expect(request.failure()).toBeNull();
        await leaveLibrary(page);
        await expect.poll(() => request.failure()?.errorText).toContain('ERR_ABORTED');
    } finally {
        pending.resolve();
    }
    expect({ writes, downloads }).toEqual({ writes: [], downloads: [] });
});

test('图片解码期间离开资料库会释放临时地址', async ({ page }) => {
    const { preview, image, reads, writes, downloads } = await openImageDetail(page);
    await expect(image).toHaveJSProperty('naturalWidth', 1);
    const probe = await page.evaluateHandle(() => {
        const decode = HTMLImageElement.prototype.decode;
        const state = { url: '', resume: () => {} };

        HTMLImageElement.prototype.decode = async function () {
            await decode.call(this);
            if (!this.src.startsWith('blob:')) return;
            state.url = this.src;
            await new Promise<void>((resolve) => {
                state.resume = resolve;
            });
        };
        return state;
    });
    const readable = () =>
        probe.evaluate((state) =>
            fetch(state.url).then(
                () => true,
                () => false,
            ),
        );

    try {
        await preview.click();
        await expect.poll(() => probe.evaluate((state) => state.url)).toMatch(/^blob:/);
        expect(await readable()).toBe(true);
        await leaveLibrary(page);
        await expect.poll(readable).toBe(false);
    } finally {
        await probe.evaluate((state) => state.resume());
    }
    expect(await readable()).toBe(false);
    expect({ reads, writes, downloads }).toEqual({ reads: ['2', '2'], writes: [], downloads: [] });
});

test('图片预览回读新版后移除旧图，再次预览使用新正文版本', async ({ page }) => {
    const { editor, preview, image, selected, reads, writes, downloads } = await openImageDetail(page);
    await expect(image).toHaveJSProperty('naturalWidth', 1);
    const oldUrl = await image.getAttribute('src');

    Object.assign(selected, { version: 8, content_version: 3, filename: '第三版.png' });
    await preview.click();
    await expect(editor.getByText('V3', { exact: true })).toBeVisible();
    await expect(image).toHaveJSProperty('naturalWidth', 1);
    expect(await image.getAttribute('src')).not.toBe(oldUrl);
    expect({ reads, writes, downloads }).toEqual({ reads: ['2', '3'], writes: [], downloads: [] });
});
