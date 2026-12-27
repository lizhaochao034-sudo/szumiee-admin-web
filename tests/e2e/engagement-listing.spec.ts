// 在浏览器中验证资料列表的翻页、重新读取与请求顺序。
import { expect, test, type Page } from './isolatedTest';

const rootFolders = Array.from({ length: 101 }, (_, index) => ({
    folder_id: 'folder-' + index,
    parent_id: null,
    name: '根目录 ' + index,
    version: 1,
    kind: 'custom',
}));

function paginate<T>(rows: T[], url: URL) {
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const end = offset + Number(url.searchParams.get('limit') ?? 20);

    return { items: rows.slice(offset, end), next_offset: end < rows.length ? end : null };
}

test.beforeEach(async ({ page }) => {
    await page.route('**/api/auth/me', (route) =>
        route.fulfill({
            json: {
                id: 'admin',
                name: '资料管理员',
                role: 'super_admin',
                write_capabilities: { business_admin: true, library_folder_write: true, library_file_write: true },
            },
        }),
    );
    await page.route('**/api/auth/library/folders?*', (route) => {
        const url = new URL(route.request().url());
        const rows = url.searchParams.has('parent_id') ? [] : rootFolders;

        return route.fulfill({ json: paginate(rows, url) });
    });
    await page.route('**/api/auth/library/files?*', (route) =>
        route.fulfill({ json: { items: [], next_offset: null } }),
    );
});

test('一级目录与文件合并分页，翻页后只清空本页选择', async ({ page }) => {
    await page.goto('/documents');
    const rows = page.locator('.zl tbody tr');
    await expect(rows).toHaveCount(20);
    await page.getByLabel('全选当前页').check();
    await expect(page.getByText('已选 20 项')).toBeVisible();
    await page.getByLabel('下一页').click();
    await expect(page.locator('.zl tbody input:checked')).toHaveCount(0);
    await expect(rows.first()).toContainText('根目录 20');
    await page.getByLabel('第 6 页').click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('根目录 100');
});
test('后续分页读取失败可重试，不误报空目录', async ({ page }) => {
    let fail = true;
    await page.route('**/api/auth/library/folders?*', (route) => {
        const url = new URL(route.request().url());
        if (fail && Number(url.searchParams.get('offset')) > 0) {
            fail = false;
            return route.fulfill({ status: 503, json: { detail: '不可用' } });
        }
        return route.fulfill({ json: paginate(rootFolders, url) });
    });
    await page.goto('/documents');
    await expect(page.getByText('资料加载失败', { exact: false })).toBeVisible();
    await page.getByText('重试', { exact: true }).click();
    await expect(page.locator('.zl tbody tr')).toHaveCount(20);
});
test('取消已废弃入口，回收站禁止伪造清空或调用旧归档', async ({ page }) => {
    const writes: string[] = [];
    page.on('request', (req) => {
        if (req.method() !== 'GET' || req.url().includes('route-archives')) writes.push(req.url());
    });
    await page.goto('/documents');
    await expect(page.getByText('路线归档资料')).toHaveCount(0);
    await page.locator('.zl-head button').click();
    await expect(page.getByText('回收站接口待接入')).toBeVisible();
    await page.getByText('清空回收站').click();
    await page.getByRole('dialog').getByRole('textbox').fill('清空回收站');
    await expect(page.getByRole('button', { name: '确认清空' })).toBeDisabled();
    expect(writes).toEqual([]);
});
test('搜索仅匹配文件，按历史分类定位后恢复选中行以外的浏览状态', async ({ page }) => {
    const data = { ...handout, category: '旧分类', folder_id: rootFolders[0].folder_id };
    await page.route(filePath + '?*', (route) => route.fulfill({ json: { items: [data], next_offset: null } }));
    await page.route('**/library/folders/*/path', (route) => route.fulfill({ json: [rootFolders[0]] }));
    await page.goto('/documents');
    const search = page.getByLabel('搜索所有目录的文件');
    await search.fill('旧分类');
    await expect(page.locator('.zl tbody tr')).toHaveCount(1);
    await page.getByText('定位', { exact: true }).click();
    await expect(search).toHaveValue('');
    await expect(page.locator('.zl-found')).toContainText(handout.title);
    await expect(page.locator('.zl tbody input:checked')).toHaveCount(0);
    await page.getByText('全部资料', { exact: true }).click();
    await expect(page.locator('.zl tbody tr')).toHaveCount(20);
});
test('快速切换搜索词时只显示最后一次的匹配结果', async ({ page }) => {
    await page.route(filePath + '?*', (route) => route.fulfill({ json: { items: [handout], next_offset: null } }));
    await page.goto('/documents');
    const search = page.getByLabel('搜索所有目录的文件');
    await search.fill('讲义');
    await search.fill('空结果');
    await expect(page.getByText('未找到相关文件', { exact: false })).toBeVisible();
    await search.fill('讲义');
    await expect(page.locator('.zl tbody tr')).toHaveCount(1);
    await expect(page.locator('.zl tbody tr')).toContainText('课程讲义');
});
test('被课程使用的资料只读展示使用记录并保护原件', async ({ page }) => {
    const current = { ...handout, course_usages: [{ course_name: '实验课', content_version: 2, source: 'draft' }] };
    await page.route(filePath + '?*', (route) => route.fulfill({ json: { items: [current], next_offset: null } }));
    await page.route(filePath + '/' + handout.file_id, (route) => route.fulfill({ json: current }));
    await page.goto('/documents');
    await page.getByLabel('搜索所有目录的文件').fill('课程讲义');
    await page.getByText('详情', { exact: true }).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByText('实验课', { exact: false })).toBeVisible();
    await modal.getByText('编辑资料').click();
    await expect(modal.getByText('添加引用')).toHaveCount(0);
    await modal.getByText('删除', { exact: true }).click();
    await expect(page.getByText('知道了')).toBeVisible();
});
const handout = {
    file_id: 'c0a80101-0000-4000-8000-000000000001',
    folder_id: null,
    title: '课程讲义',
    filename: 'demo.txt',
    purpose: 'general',
    description: null,
    category: null,
    media_type: 'application/octet-stream',
    size_bytes: 14,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
    version: 7,
    content_version: 2,
    references: [],
    course_usages: [],
};
const filePath = '**/api/auth/library/files';
const otherFile = 'c0a80101-0000-4000-8000-000000000002';
const newFile = { ...handout, file_id: otherFile, version: 1, content_version: 1 };
// 新版不再在上传流程中修改课程引用，覆盖入口、权限和上传请求边界。
async function startUpload(page: Page) {
    await page.goto('/documents');
    await page.getByText('上传文件', { exact: true }).click();
    const modal = page.getByRole('dialog', { name: '上传文件' });
    await modal
        .getByLabel('本机文件', { exact: true })
        .setInputFiles({ name: 'demo.txt', mimeType: 'text/plain', buffer: Buffer.from('01234567890123') });
    await modal.getByLabel('资料标题').fill(handout.title);
    return { modal, save: modal.getByRole('button', { name: '确认上传' }) };
}
test('上传不展示旧控件且不读取课程草稿', async ({ page }) => {
    const retired = ['用途', '分类', '目录 ID', '关联课程草稿', '选择课程草稿（选填）', '添加引用', '目标父目录 ID'];
    const calls: string[] = [];
    page.on('request', (r) => {
        if (r.url().includes('learning/courses')) calls.push(r.url());
    });
    const { modal } = await startUpload(page);
    for (const unwanted of retired) await expect(modal.getByText(unwanted)).toHaveCount(0);
    await expect(modal.getByLabel('资料标题')).toHaveValue(handout.title);
    expect(calls).toEqual([]);
});
test('上传重名时保留两份需要显式勾选，不能隐式替换旧版', async ({ page }) => {
    await page.route(filePath + '?*', (route) => route.fulfill({ json: { items: [handout], next_offset: null } }));
    const { modal, save } = await startUpload(page);
    await expect(modal.getByText('保留两份')).toBeVisible();
    await expect(save).toBeDisabled();
    const keepBoth = modal.getByRole('checkbox', { name: '保留两份' });
    await keepBoth.check();
    await expect(modal.getByLabel('资料标题')).toHaveValue(handout.title);
    await expect(save).toBeEnabled();
    await keepBoth.uncheck();
    await expect(modal.getByLabel('资料标题')).toHaveValue(handout.title);
    await expect(save).toBeDisabled();
});
for (const scenario of ['中断', '服务异常', '缺少标识', '错误版本', '错误目录', '错误大小', '非约定成功码']) {
    test('资料新建未确认时草稿保留且不会重复写入 · ' + scenario, async ({ page }) => {
        let uploads = 0;
        await page.route(filePath, (route) => {
            expect(route.request().method()).toBe('POST');
            expect(route.request().postData()).not.toContain('replace_file_id');
            uploads++;
            if (scenario === '中断') return route.abort('failed');
            if (scenario === '服务异常') return route.fulfill({ status: 503, json: { detail: '服务暂不可用' } });
            const json = { ...newFile, folder_id: null as string | null };

            if (scenario === '缺少标识') json['file_id'] = '';
            if (scenario === '错误版本') json['content_version'] = 0;
            if (scenario === '错误目录') json['folder_id'] = otherFile;
            if (scenario === '错误大小') json['size_bytes']++;
            return route.fulfill({ status: scenario === '非约定成功码' ? 200 : 201, json });
        });
        const { modal, save } = await startUpload(page);
        await save.click();
        await expect(modal.getByRole('alert')).toContainText('上传结果未确认');
        await expect(save).toBeDisabled();
        await expect(modal.getByLabel('资料标题')).toHaveValue(handout.title);
        expect(uploads).toBe(1);
    });
}

test('上传明确拒绝后可以改名重试且只写入文件', async ({ page }) => {
    let uploads = 0;
    await page.route(filePath, (route) => {
        const body = route.request().postData() ?? '';
        expect(body).toContain('general');
        expect(body).not.toContain('replace_file_id');
        if (++uploads === 1) return route.fulfill({ status: 422, json: { detail: '标题无效' } });
        expect(body).toContain('修正标题');
        return route.fulfill({ status: 201, json: { ...newFile, title: '修正标题' } });
    });
    const { modal, save } = await startUpload(page);
    await save.click();
    await expect(modal.getByRole('alert')).toContainText('422');
    await modal.getByLabel('资料标题').fill('修正标题');
    await save.click();
    await expect(modal).toBeHidden();
    expect(uploads).toBe(2);
});
const changedFile = { ...handout, version: 8, content_version: 3, filename: '新版讲义.txt', size_bytes: 6 };
const scenarios = [
    '成功',
    '中断',
    '错误标识',
    '版本未变',
    '元数据未变',
    '冲突',
    '明确拒绝',
    '未确认且回读失败',
    '成功但回读失败',
    '成功但回读旧版本',
    '成功但回读其他文件',
];

for (const scenario of scenarios) {
    test('资料替换核实版本且不重复写入 · ' + scenario, async ({ page }) => {
        let reads = 0;
        let writes = 0;

        await page.route(filePath + '?*', (route) => route.fulfill({ json: { items: [handout], next_offset: null } }));
        await page.route(filePath + '/' + handout['file_id'], (route) => {
            expect(route.request().method()).toBe('GET');
            if (++reads === 1) return route.fulfill({ json: handout });
            if (reads === 2 && scenario.endsWith('回读失败')) return route.abort('failed');
            if (scenario === '成功但回读旧版本') return route.fulfill({ json: handout });
            if (scenario === '成功但回读其他文件') {
                return route.fulfill({ json: { ...changedFile, file_id: otherFile, version: 9 } });
            }

            return route.fulfill({ json: changedFile });
        });
        await page.route(filePath, (route) => {
            const request = route.request();
            const data = request.postData();

            writes++;
            expect(request.method()).toBe('POST');
            expect(data).toContain('name="replace_file_id"\r\n\r\n' + handout['file_id']);
            expect(data).toContain('name="expected_version"\r\n\r\n7');
            expect(data).toContain('name="purpose"\r\n\r\ngeneral');
            expect(data).not.toMatch(/name="(title|description|folder_id)"/);
            if (scenario === '中断') return route.abort('failed');
            if (scenario === '冲突') return route.fulfill({ status: 409, json: { detail: '版本变化' } });
            if (scenario === '明确拒绝') return route.fulfill({ status: 415, json: { detail: '格式不支持' } });
            if (scenario === '未确认且回读失败') return route.fulfill({ status: 503, json: { detail: '稍后核对' } });
            const json = { ...changedFile };

            if (scenario === '错误标识') json['file_id'] = otherFile;
            if (scenario === '版本未变') json['content_version'] = 2;
            if (scenario === '元数据未变') json['version'] = 7;
            return route.fulfill({ status: 201, json });
        });
        await page.goto('/documents');
        await page.getByLabel('搜索所有目录的文件').fill(handout.title);
        await page.getByText('详情', { exact: true }).click();
        await page.getByText('编辑资料', { exact: true }).click();
        const editor = page.getByRole('dialog', { name: '编辑资料' });
        const title = editor.getByLabel('资料标题');
        await title.fill('尚未保存的标题');
        await editor
            .getByLabel('替换文件')
            .setInputFiles({ name: changedFile.filename, mimeType: 'text/plain', buffer: Buffer.from('second') });
        await editor.getByText('确认替换', { exact: true }).click();
        await page.getByRole('button', { name: '确认替换' }).last().click();
        const alert = editor.getByRole('alert');
        if (scenario === '成功') {
            await expect(page.getByText('文件内容已替换', { exact: true })).toBeVisible();
            await expect(editor.getByText(/V3/)).toBeVisible();
            expect(reads).toBe(2);
        } else if (scenario.startsWith('成功但')) {
            await expect(alert).toContainText('文件内容已替换，详情读取失败');
            await expect(editor.getByText(/V3/)).toBeVisible();
            expect(reads).toBe(2);
        } else if (scenario === '明确拒绝') {
            await expect(alert).toContainText('415');
            await expect(editor.getByText('确认替换')).toBeEnabled();
        } else {
            await expect(alert).toContainText(scenario === '冲突' ? '409' : '替换结果未确认');
            await expect(editor.getByText('确认替换')).toBeDisabled();
        }
        expect(writes).toBe(1);
        await expect(title).toHaveValue('尚未保存的标题');
        if (scenario === '成功') {
            const patches: unknown[] = [];
            await page.route(filePath + '/' + handout.file_id, (route) => {
                if (route.request().method() === 'PATCH') patches.push(route.request().postDataJSON());
                return route.fulfill({ json: { ...changedFile, title: '尚未保存的标题', version: 9 } });
            });
            await editor.getByText('保存', { exact: true }).click();
            await expect(page.getByText('资料信息已保存')).toBeVisible();
            expect(patches).toEqual([{ expected_version: 8, title: '尚未保存的标题' }]);
            expect(writes).toBe(1);
        }
    });
}
