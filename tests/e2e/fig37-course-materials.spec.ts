// 用独占 PostgreSQL 和真实管理 API 回归课程资源的草稿和发布流程。
import { test, expect, type Page, type Route } from '@playwright/test';
import { readIsolatedCourse, saveIsolatedCourse } from './liveCourse';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

const serverScript = `import json,os,socket,sys,uuid
sys.path.insert(0,'tests')
from postgres_fixture import run_isolated,migrate_auth,ROOT
from shared_course_create import SCHEMA,password_hasher
from shared_assignment_write import ASSIGNMENTS
from shared_route_draft import ROUTE_SCHEMA
import uvicorn, threading

def run(db):
    # 保存前读取真实路线引用。复用空路线表，课程由作业测试数据提供，避免重复插入。
    db.execute(SCHEMA + ASSIGNMENTS + ROUTE_SCHEMA.partition('INSERT INTO zg.course (')[0])
    db.execute(
        'CREATE TABLE zg.todo(task_id text); CREATE TABLE zg.task_progress(course_id '
        'text,chapter_id text,task_id text);')
    db.execute((ROOT/'migrations/shared/assignment_files.sql').read_text())
    db.execute((ROOT/'migrations/shared/admin_course_versions.sql').read_text())
    db.execute((ROOT/'migrations/shared/admin_library_folders.sql').read_text())
    db.execute((ROOT/'migrations/shared/admin_library.sql').read_text())
    db.execute((ROOT/'migrations/shared/admin_course_library_material.sql').read_text())
    db.execute((ROOT/'migrations/shared/admin_course_material_notes.sql').read_text())
    db.execute((ROOT/'migrations/shared/admin_chapter_description.sql').read_text())
    db.execute((ROOT/'migrations/shared/admin_chapter_reference_links.sql').read_text())
    db.execute((ROOT/'migrations/shared/admin_chapter_library_material.sql').read_text())
    db.execute("INSERT INTO zg.chapter VALUES ('c','one',1,'示例章节','01')")
    db.execute("INSERT INTO zg.task VALUES ('c','one','same','阅读章节材料','01',1,NULL,35,true,'required')")
    db.execute("INSERT INTO zg.task VALUES ('c','one','changed','旧任务','02',2,NULL,45,true,'required')")
    db.execute("INSERT INTO zg.course_material VALUES ('c',1,'原有文件','manual.pdf',NULL)")
    migrate_auth()
    identifier=str(uuid.uuid4())
    db.execute(
        'INSERT INTO admin_auth.admin_account '
        '(admin_account_id,name,account,password_hash,role) VALUES '
        '(%s,%s,%s,%s,%s)',(identifier,'课程管理员','course-test',password_hasher.hash('test-only-password'),'super_admin'))
    db.execute("INSERT INTO zg.admin_library_folder (folder_id,parent_id,kind,name) VALUES "
               "('32323232-3232-4232-8232-323232323232',NULL,'general','课程资料'),"
               "('33333333-3333-4333-8333-333333333333','32323232-3232-4232-8232-323232323232',"
               "'general','讲义目录')")
    db.execute("INSERT INTO zg.admin_library_file (file_id,folder_id,owner_id,title,purpose) "
               "VALUES ('31313131-3131-4131-8131-313131313131','33333333-3333-4333-8333-333333333333',"
               "'fixture','隔离课程讲义','general'); "
               "INSERT INTO zg.admin_library_file_version "
               "(file_id,content_version,filename,media_type,size_bytes,content,actor_id) "
               "VALUES ('31313131-3131-4131-8131-313131313131',1,'lesson.txt','application/octet-stream',3,"
               "decode('616263','hex'),'fixture')")
    os.environ.update(LEARNING_COURSE_CREATOR_MAP=json.dumps({identifier:'mapped'}),
        ADMIN_LIBRARY_WRITE_ENABLED='true', ADMIN_LIBRARY_WRITE_DATABASE_URL=os.environ['DATABASE_URL'],
        LEARNING_ASSIGNMENT_WRITE_ENABLED='true',LEARNING_DATABASE_URL=os.environ['DATABASE_URL'],
        LEARNING_COURSE_VERSION_WRITE_ENABLED='true',
        LEARNING_COURSE_VERSION_WRITE_DATABASE_URL=os.environ['DATABASE_URL'])
    from app.main import app
    sock=socket.socket();sock.bind(('127.0.0.1',0));sock.listen(128)
    print('FIG37_PORT='+str(sock.getsockname()[1]),flush=True)
    server = uvicorn.Server(uvicorn.Config(app, log_level='error'))
    def stop():
        sys.stdin.read()
        server.should_exit = True
    threading.Thread(target=stop, daemon=True).start()
    server.run(sockets=[sock])
run_isolated(run)`;
let backend: ChildProcess;
let base: string;

// 后端只能来自本用例即时创建的 loopback 进程，避免写入外部服务。
test.beforeEach(async () => {
    const cwd = resolve(process.env['ADMIN_API_DIR'] ?? '../admin-backend');
    backend = spawn(resolve(cwd, '.venv/bin/python'), ['-u', '-c', serverScript], { cwd, stdio: 'pipe' });
    const lines = createInterface({ input: backend.stdout! });
    let diagnostic = '';
    backend.stderr!.on('data', (part) => {
        diagnostic += part.toString();
    });
    base = await new Promise<string>((done, fail) => {
        lines.on('line', (value) => {
            if (/^FIG37_PORT=\d+$/.test(value)) done('http://127.0.0.1:' + value.split('=')[1]);
        });
        backend.once('error', fail);
        backend.once('exit', (code) => fail(new Error('隔离 API 退出 ' + code + ': ' + diagnostic)));
    });
});

test.afterEach(async () => {
    if (backend?.pid && backend.exitCode === null && backend.signalCode === null) {
        const closed = once(backend, 'close');
        // 通过管道通知服务退出，确保一次性测试库的 finally 有机会执行。
        backend.stdin!.end();
        expect(await closed).toEqual([0, null]);
    }
});

function fetchIsolatedApi(route: Route) {
    const target = new URL(route.request().url());

    return route.fetch({
        url: base + target.pathname + target.search,
        headers: { ...route.request().headers(), origin: 'http://127.0.0.1:5173' },
        maxRedirects: 0,
    });
}

test.beforeEach(async ({ context }) => {
    await context.route('**/api/auth/**', async (route) => {
        await route.fulfill({ response: await fetchIsolatedApi(route) });
    });
});

async function loginCourseAdmin(page: Page) {
    page.setDefaultTimeout(7000);
    await page.goto('/login');
    const login = await page.evaluate(
        async () =>
            (
                await fetch('/api/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ account: 'course-test', password: 'test-only-password' }),
                })
            ).status,
    );

    expect(login).toBe(200);
}

test('图 3-38 个人设置保存头像和联系方式，刷新后回读', async ({ page }, info) => {
    await loginCourseAdmin(page);
    await page.goto('/settings');
    const name = page.getByRole('textbox', { name: /姓名/ });
    const contact = page.getByPlaceholder('手机、邮箱或其他联系信息（选填）');
    const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=',
        'base64',
    );

    await expect(name).toHaveValue('课程管理员');
    await name.fill('隔离设置管理员');
    await contact.fill('profile@example.test');
    await page.getByLabel('头像图片').setInputFiles({ name: 'profile.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByAltText('待保存头像')).toBeVisible();
    const saved = page.waitForResponse(
        (response) => new URL(response.url()).pathname === '/api/auth/me' && response.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: '保存资料' }).click();
    const patch = await saved;

    expect(patch.status()).toBe(200);
    const profile = await patch.json();
    expect(profile).toMatchObject({ name: '隔离设置管理员', contact: 'profile@example.test' });
    expect(profile.avatar_file_id).toMatch(/^[a-f0-9-]{36}$/);
    await expect(page.getByText('资料已保存')).toBeVisible();
    const avatarPath = '/api/auth/library/files/' + profile.avatar_file_id + '/content';
    // 刷新前触发的图片请求可能随导航释放。直接验证新文档中显示的头像和同源回读的字节。
    await page.reload();
    const image = page.locator('img[src^="' + avatarPath + '"]').first();
    await expect(image).toBeVisible();
    await image.evaluate((el: HTMLImageElement) => el.decode());
    const avatar = await image.evaluate(async (el: HTMLImageElement) => {
        const response = await fetch(el.src, { cache: 'no-store' });
        return { status: response.status, bytes: Array.from(new Uint8Array(await response.arrayBuffer())) };
    });
    expect(avatar.status).toBe(200);
    expect(Buffer.from(avatar.bytes)).toEqual(png);
    await expect(name).toHaveValue('隔离设置管理员');
    await expect(contact).toHaveValue('profile@example.test');
    await expect(page.getByText('资料已保存')).toBeVisible();
    await page.screenshot({ path: info.outputPath('figure-3-38-live.png'), animations: 'disabled' });
});

test('图 3-36 资料管理单独上传，不在资料页改写课程草稿', async ({ page }, info) => {
    await loginCourseAdmin(page);
    const writes: string[] = [];
    page.on('request', (r) => {
        if (r.method() !== 'GET' && r.url().includes('/learning/')) writes.push(r.url());
    });
    await page.goto('/documents');
    await page.getByText('上传文件', { exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '上传文件' });
    await dialog.getByLabel(/本机文件/).setInputFiles({
        name: 'library-course-binding.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('isolated handout'),
    });
    await expect(dialog.getByText('关联课程草稿')).toHaveCount(0);
    await dialog.getByText('确认上传').click();
    await expect(dialog).toBeHidden();

    await page.reload();
    const row = page.getByRole('row').filter({ hasText: 'library-course-binding' });
    await row.getByRole('button', { name: '详情', exact: true }).click();
    const detail = page.getByRole('dialog', { name: '资料详情' });
    await expect(detail.getByText('关联及使用情况')).toBeVisible();
    await expect(detail.getByText('V1', { exact: true })).toBeVisible();
    expect(writes).toEqual([]);
    await page.screenshot({ path: info.outputPath('figure-3-36-library-detail.png'), animations: 'disabled' });
});

const fileId = '31313131-3131-4131-8131-313131313131';
const filesPath = '/api/auth/library/files';
const filePath = filesPath + '/' + fileId;
const pinnedUrl = filePath + '/content?content_version=1';
const courseUrl = '/learning/routes?view=courses&course=c';
const label = '资料名称（选填）';
const description = '资料说明（选填）';
const openEditor = (page: Page) => page.getByRole('button', { name: '编辑课程', exact: true }).click();
const openChapter = (page: Page) => page.locator('.ce-chapters button').first().click();
const resource = (page: Page, text: string) => page.locator('.course-resources li').filter({ hasText: text });
const fileLink = (page: Page) => resource(page, 'lesson.txt').getByRole('link', { name: 'lesson.txt', exact: true });
const archive = (page: Page, version: number) =>
    page.evaluate(
        async (path) => {
            const response = await fetch(path, { method: 'DELETE' });
            return { status: response.status, detail: (await response.json()).detail };
        },
        filePath + '?expected_version=' + version,
    );

async function expectLegacyMaterial(page: Page) {
    const item = resource(page, '原有文件');
    await expect(item).toBeVisible();
    await expect(item.getByRole('link')).toHaveCount(0);
}

async function pickFile(page: Page, testSearch = false) {
    await page.getByRole('button', { name: '从资料库选取' }).click();
    const picker = page.getByRole('dialog', { name: '从资料库选取' });
    const confirm = picker.getByRole('button', { name: '关联所选资料' });
    const file = picker.getByRole('checkbox', { name: '隔离课程讲义' });
    await expect(confirm).toBeDisabled();
    if (testSearch) {
        const search = picker.getByLabel('搜索资料名称');
        await search.fill('找不到的资料');
        await search.press('Enter');
        await expect(picker.getByText('无匹配资料')).toBeVisible();
        await search.fill('隔离课程讲义');
        await search.press('Enter');
    }
    await file.check();
    await confirm.click();
    await expect(picker).toBeHidden();
    await expect(fileLink(page)).toHaveAttribute('href', pinnedUrl);
}

async function removeMaterial(page: Page, name: string) {
    const row = resource(page, name);
    await row.getByRole('button', { name: '移除' }).click();
    const confirm = page.getByRole('dialog').last();
    await confirm.getByRole('button', { name: '移除', exact: true }).click();
    await expect(row).toHaveCount(0);
    await expect(confirm).toBeHidden();
}

async function addLink(page: Page, title: string, url: string, text?: string) {
    await page.getByRole('button', { name: '添加资料', exact: true }).click();
    const add = page.getByRole('dialog', { name: '添加资料' });
    await add.getByRole('tab', { name: '外部链接' }).click();
    const address = add.getByLabel('链接地址');
    const confirm = add.getByRole('button', { name: '添加资料', exact: true });
    for (const invalid of ['ftp://example.test/file', 'https://user:password@example.test/']) {
        await address.fill(invalid);
        await expect(confirm).toBeDisabled();
        await expect(add.getByText('请输入以 http:// 或 https:// 开头的有效网址')).toBeVisible();
    }
    await address.fill(url);
    await add.getByRole('textbox', { name: label }).fill(title);
    if (text) {
        await add.getByRole('textbox', { name: description }).fill(text);
        await add.locator('summary').click();
        await expect(add.getByLabel('整组说明')).toBeDisabled();
    } else await expect(add.getByRole('textbox', { name: description })).toBeDisabled();
    await confirm.click();
    await expect(add).toBeHidden();
    await expect(resource(page, title).getByRole('link')).toHaveAttribute('href', url);
}

test('图 3-7 课程资料、章节链接、PDF、刷新与历史引用保护', async ({ page }) => {
    test.setTimeout(90000);
    await loginCourseAdmin(page);
    await page.goto(courseUrl);
    await openEditor(page);
    const before = await readIsolatedCourse(page);
    const uploads: number[] = [];
    page.on('response', (r) => {
        if (new URL(r.url()).pathname === filesPath && r.request().method() === 'POST') uploads.push(r.status());
    });
    await expectLegacyMaterial(page);
    await pickFile(page, true);
    const request = page.waitForRequest((r) => new URL(r.url()).pathname.endsWith('/content'));
    const download = page.waitForEvent('download');
    await fileLink(page).click();
    const content = new URL((await request).url());
    expect(content.pathname).toBe(filePath + '/content');
    expect(content.searchParams.get('disposition')).toBe('download');
    expect(content.searchParams.get('content_version')).toBe('1');
    expect(await readFile(await (await download).path(), 'utf8')).toBe('abc');
    await addLink(page, '网课链接', 'https://example.test/lesson');
    await addLink(page, '网盘链接', 'http://example.test/folder');
    await page.getByRole('button', { name: '添加资料', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '添加资料' });
    const choose = dialog.locator('input[type=file]');
    const confirm = dialog.getByRole('button', { name: '添加资料', exact: true });
    await choose.setInputFiles({ name: '错误.pdf', mimeType: 'application/pdf', buffer: Buffer.from('wrong') });
    await expect(dialog.getByText(/不是有效的 PDF 文件/)).toBeVisible();
    await expect(confirm).toBeDisabled();
    await choose.setInputFiles({
        name: '说明.docx',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('test'),
    });
    await expect(dialog.getByText(/Word 上传接口待接入/)).toBeVisible();
    await expect(confirm).toBeDisabled();
    const pdf = Buffer.from('%PDF-1.4\n%%EOF\n');
    await choose.setInputFiles({ name: '课程讲义.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect(confirm).toBeEnabled();
    await dialog.getByLabel(label).fill('本节 PDF');
    await expect(dialog.getByLabel(description)).toBeDisabled();
    await dialog.locator('summary').click();
    await dialog.getByLabel('整组说明').fill('下载讲义后按章节练习');
    await confirm.click();
    await expect(dialog).toBeHidden();
    await openChapter(page);
    const points = page.getByLabel('章节说明', { exact: true });
    await points.fill('先配置编译器，再运行示例。');
    const chapterUrl = 'https://example.test/manual';
    await addLink(page, '编译器手册', chapterUrl, '先看安装部分');
    await resource(page, '编译器手册').getByRole('button', { name: '编辑' }).click();
    const edit = page.getByRole('dialog', { name: '编辑资料' });
    await edit.getByLabel(label).fill('编译器安装手册');
    await edit.getByRole('button', { name: '保存修改' }).click();
    await expect(edit).toBeHidden();
    await page.getByRole('button', { name: '返回课程', exact: true }).click();
    expect(uploads).toEqual([]);
    expect(await readIsolatedCourse(page)).toEqual(before);
    const saved = await saveIsolatedCourse(page);
    expect(uploads).toEqual([201]);
    expect(saved.payload.material_notes).toBe('下载讲义后按章节练习');
    expect(saved.payload.materials).toHaveLength(5);
    expect(saved.payload.materials).toEqual(
        expect.arrayContaining([
            expect.objectContaining({ name: '原有文件', oss_key: 'manual.pdf' }),
            expect.objectContaining({ name: 'lesson.txt', library_file_id: fileId, library_content_version: 1 }),
            expect.objectContaining({
                name: '本节 PDF',
                library_file_id: expect.any(String),
                library_content_version: 1,
            }),
        ]),
    );
    const reference = { name: '编译器安装手册', url: chapterUrl, description: '先看安装部分' };
    expect(saved.payload.chapters[0].reference_links).toEqual([reference]);
    await page.reload();
    await openEditor(page);
    await expect(resource(page, '网课链接').getByRole('link')).toHaveAttribute('href', 'https://example.test/lesson');
    await expect(resource(page, '网盘链接').getByRole('link')).toHaveAttribute('href', 'http://example.test/folder');
    await expect(page.getByText(/下载讲义后按章节练习/)).toBeVisible();
    await expect(fileLink(page)).toHaveAttribute('href', pinnedUrl);
    await expectLegacyMaterial(page);
    const [pdfDownload] = await Promise.all([
        page.waitForEvent('download'),
        resource(page, '本节 PDF').getByRole('link').click(),
    ]);
    expect(pdfDownload.suggestedFilename()).toBe('课程讲义.pdf');
    expect(await readFile(await pdfDownload.path())).toEqual(pdf);
    expect(await archive(page, 1)).toEqual({ status: 409, detail: '资料仍被课程草稿引用' });
    await removeMaterial(page, 'lesson.txt');
    await resource(page, '网课链接').getByRole('button', { name: '编辑' }).click();
    await edit.getByLabel('链接地址').fill('https://example.test/replacement');
    await edit.getByRole('button', { name: '保存修改' }).click();
    await expect(edit).toBeHidden();
    await openChapter(page);
    await expect(points).toHaveValue('先配置编译器，再运行示例。');
    await expect(resource(page, '编译器安装手册').getByRole('link')).toHaveAttribute('href', chapterUrl);
    await expect(resource(page, '编译器安装手册')).toContainText('先看安装部分');
    await removeMaterial(page, '编译器安装手册');
    await page.getByRole('button', { name: '返回课程', exact: true }).click();
    await saveIsolatedCourse(page);
    const current = await readIsolatedCourse(page);
    expect(current.chapters[0].reference_links).toEqual([]);
    expect(current.materials).toContainEqual(expect.objectContaining({ url: 'https://example.test/replacement' }));
    expect(await archive(page, 1)).toEqual({ status: 409, detail: '资料仍被课程发布版本引用' });
    const frozen = (await readIsolatedCourse(page, '/versions/' + saved.id)).snapshot;
    expect(frozen.material_notes).toBe('下载讲义后按章节练习');
    expect(frozen.materials).toContainEqual(expect.objectContaining({ url: 'https://example.test/lesson' }));
    expect(frozen.materials).toContainEqual(
        expect.objectContaining({ library_file_id: fileId, library_content_version: 1 }),
    );
    expect(frozen.chapters[0].reference_links).toEqual([reference]);
    expect(uploads).toEqual([201]);
});

test('图 3-5 从资料库选取章节资料并去重', async ({ page }) => {
    // 旧版 API 不返回章节资料字段，迁移后仍验证这条兼容分支。
    await page.route('**/api/auth/learning/courses/c', async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const response = await fetchIsolatedApi(route);

        if (!response.ok()) return route.fulfill({ response });
        const draft = await response.json();
        for (const chapter of draft['chapters']) delete chapter['library_materials'];

        await route.fulfill({ status: response.status(), json: draft });
    });
    await loginCourseAdmin(page);
    await page.goto('/learning/routes?view=courses&course=c');
    await page.getByRole('button', { name: '编辑课程', exact: true }).click();
    await openChapter(page);
    await pickFile(page, true);
    const save = page.getByRole('button', { name: '保存章节', exact: true });
    await expect(save).toBeEnabled();
    const writes: string[] = [];
    page.on('request', (r) => {
        const path = new URL(r.url()).pathname;
        if (r.method() !== 'GET' && path.startsWith('/api/auth/learning/')) writes.push(path);
    });
    await save.click();
    await expect(page.locator('.ce-feedback')).toContainText('当前服务暂不支持保存章节资料关联。');
    expect(writes).toHaveLength(0);
    await page.getByRole('button', { name: '从资料库选取' }).click();
    const picker = page.getByRole('dialog', { name: '从资料库选取' });
    await expect(picker.getByRole('checkbox', { name: '隔离课程讲义' })).toBeDisabled();
    await expect(picker.getByText('已关联', { exact: true })).toBeVisible();
    await expect(picker.getByRole('button', { name: '关联所选资料' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await removeMaterial(page, 'lesson.txt');
    await expect(save).toBeDisabled();
    expect(writes).toHaveLength(0);
    await page.getByLabel('章节说明', { exact: true }).fill('其他有效字段可以保存');
    const saved = await saveIsolatedCourse(page, true);
    expect(saved.payload.chapters[0]).not.toHaveProperty('library_materials');
    expect((await readIsolatedCourse(page)).chapters[0].description).toBe('其他有效字段可以保存');
});

test('图 3-5 章节资料保存、刷新、替换库文件后原引用仍可下载', async ({ page }) => {
    await loginCourseAdmin(page);
    await page.goto(courseUrl);
    await openEditor(page);
    await openChapter(page);
    await pickFile(page);
    const saved = await saveIsolatedCourse(page, true);
    const ref = { library_file_id: fileId, library_content_version: 1 };
    expect(saved.payload.chapters[0].library_materials).toEqual([ref]);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: '章节详情' })).toBeVisible();
    await page.getByRole('button', { name: '编辑章节', exact: true }).click();
    await expect(fileLink(page)).toHaveAttribute('href', pinnedUrl);
    await expect(page.getByRole('button', { name: '保存章节', exact: true })).toBeDisabled();
    expect(await archive(page, 1)).toEqual({ status: 409, detail: '资料仍被课程章节草稿引用' });
    // 替换库中的文件后，已发布版本仍下载关联时的内容版本。
    const replacement = await page.evaluate(
        async ({ filesPath, fileId }) => {
            const form = new FormData();

            form.set('file', new File(['updated'], 'lesson-v2.txt', { type: 'text/plain' }));
            form.set('purpose', 'general');
            form.set('replace_file_id', fileId);
            form.set('expected_version', '1');
            const response = await fetch(filesPath, { method: 'POST', body: form });

            return { status: response.status, body: await response.json() };
        },
        { filesPath, fileId },
    );

    expect(replacement).toMatchObject({ status: 201, body: { content_version: 2 } });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: '章节详情' })).toBeVisible();
    await page.getByRole('button', { name: '编辑章节', exact: true }).click();
    await expect(fileLink(page)).toHaveAttribute('href', pinnedUrl);
    const [download] = await Promise.all([page.waitForEvent('download'), fileLink(page).click()]);
    expect(download.suggestedFilename()).toBe('lesson.txt');
    expect(await readFile(await download.path(), 'utf8')).toBe('abc');
    await removeMaterial(page, 'lesson.txt');
    const removed = await saveIsolatedCourse(page, true);
    expect(removed.payload.chapters[0].library_materials).toEqual([]);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: '章节详情' })).toBeVisible();
    await page.getByRole('button', { name: '编辑章节', exact: true }).click();
    await expect(page.getByText('暂无参考资料', { exact: true })).toBeVisible();
    await expect(fileLink(page)).toHaveCount(0);
    expect(await archive(page, 2)).toEqual({ status: 409, detail: '资料仍被课程发布版本引用' });
    const frozen = (await readIsolatedCourse(page, '/versions/' + saved.id)).snapshot;
    expect(frozen.chapters[0].library_materials).toEqual([expect.objectContaining({ ...ref, name: 'lesson.txt' })]);
    const original = await page.evaluate(async (path) => {
        const res = await fetch(path);
        return { status: res.status, text: await res.text() };
    }, pinnedUrl);
    expect(original).toEqual({ status: 200, text: 'abc' });
});
