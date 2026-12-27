// 在独立 PostgreSQL 和真实管理 API 上验收两个后台页面。
import { test, expect } from './isolatedTest';
import type { Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { readIsolatedCourse, saveIsolatedCourse } from './liveCourse';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

const serverScript = `import json,os,socket,sys,uuid
sys.path.insert(0,'tests')
from postgres_fixture import run_isolated,migrate_auth,ROOT
from shared_course_create import SCHEMA,password_hasher
from shared_assignment_write import ASSIGNMENTS
from shared_route_draft import ROUTE_SCHEMA
from shared_route_distribution import ACCOUNTS,WRITABLE_ROUTE
import uvicorn, threading

def run(db):
    # 保存前读取真实路线引用。复用空路线表，课程由作业测试数据提供，避免重复插入。
    db.execute(SCHEMA + ASSIGNMENTS + ROUTE_SCHEMA.partition('INSERT INTO zg.course (')[0])
    # 与共享库的任务删除保护一致，保留三列外键和已有引用的限制。
    db.execute("""
        ALTER TABLE zg.task ADD PRIMARY KEY (course_id,chapter_id,task_id),
            ADD UNIQUE (course_id,chapter_id,pos),
            ADD FOREIGN KEY (course_id,chapter_id) REFERENCES zg.chapter;
        CREATE TABLE zg.todo(task_id text);
        CREATE TABLE zg.task_progress(course_id text,chapter_id text,task_id text,
            FOREIGN KEY (course_id,chapter_id,task_id) REFERENCES zg.task ON DELETE CASCADE);
    """)
    db.execute((ROOT/'migrations/shared/assignment_files.sql').read_text())
    db.execute(ACCOUNTS + WRITABLE_ROUTE)
    db.execute("INSERT INTO zg.course_cohort VALUES ('c','2026-2027',1)")
    for name in ['admin_course_versions','admin_route_course_version','route_distribution']:
        db.execute((ROOT/'migrations/shared'/(name+'.sql')).read_text())
    db.execute("INSERT INTO zg.chapter VALUES ('c','one',1,'示例章节','01')")
    db.execute("INSERT INTO zg.chapter VALUES ('c','tail',2,'将移除的章节','02')")
    db.execute((ROOT/'migrations/shared/admin_chapter_description.sql').read_text())
    db.execute((ROOT/'migrations/shared/admin_chapter_reference_links.sql').read_text())
    db.execute("UPDATE zg.chapter SET description='保留的本章要点' WHERE chapter_id='one'")
    db.execute('UPDATE zg.chapter SET reference_links=%s::jsonb WHERE chapter_id=%s', (
        json.dumps([{'name':'参考','url':'https://example.test/reference'}]),'one'))
    db.execute("INSERT INTO zg.task VALUES ('c','one','same','阅读章节材料','01',1,NULL,35,true,'required')")
    db.execute("INSERT INTO zg.task VALUES ('c','one','changed','旧任务','02',2,NULL,45,true,'required')")
    migrate_auth()
    identifier=str(uuid.uuid4())
    db.execute(
        'INSERT INTO admin_auth.admin_account '
        '(admin_account_id,name,account,password_hash,role) VALUES '
        '(%s,%s,%s,%s,%s)',(identifier,'课程管理员','course-test',password_hasher.hash('test-only-password'),'super_admin'))
    os.environ.update(LEARNING_COURSE_CREATOR_MAP=json.dumps({identifier:'mapped'}),
        LEARNING_ASSIGNMENT_WRITE_ENABLED='true',LEARNING_DATABASE_URL=os.environ['DATABASE_URL'],
        LEARNING_COURSE_VERSION_WRITE_ENABLED='true',
        LEARNING_COURSE_VERSION_WRITE_DATABASE_URL=os.environ['DATABASE_URL'])
    from app.main import app
    sock=socket.socket();sock.bind(('127.0.0.1',0));sock.listen(128)
    print('BATCH6_PORT='+str(sock.getsockname()[1]),flush=True)
    server = uvicorn.Server(uvicorn.Config(app, log_level='error'))
    def stop():
        sys.stdin.read()
        server.should_exit = True
    threading.Thread(target=stop, daemon=True).start()
    server.run(sockets=[sock])
run_isolated(run,route_write=True)`;
let backend: ChildProcess;
let base: string;

// 后端只能来自本用例即时创建的 loopback 进程，避免写入外部服务。
// 每个用例独立启动临时库，首个用例发布的任务不应影响另一个用例中尚未发布的课程。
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
            if (/^BATCH6_PORT=\d+$/.test(value)) done('http://127.0.0.1:' + value.split('=')[1]);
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

test.beforeEach(async ({ page }) => {
    await page.route('**/api/auth/**', async (route) => {
        const target = new URL(route.request().url());
        const response = await route.fetch({
            url: base + target.pathname + target.search,
            headers: { ...route.request().headers(), origin: 'http://127.0.0.1:5173' },
            maxRedirects: 0,
        });
        await route.fulfill({ response });
    });
});

async function editFixtureCourse(page: Page) {
    await page.goto('/login');
    const logged = await page.evaluate(
        async () =>
            (
                await fetch('/api/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ account: 'course-test', password: 'test-only-password' }),
                })
            ).status,
    );
    expect(logged).toBe(200);
    await page.goto('/learning/routes?view=courses&course=c');
    await page.getByRole('button', { name: '编辑课程', exact: true }).click();
}

test('独立课程草稿、发布快照与大作业附件生命周期', async ({ page }) => {
    test.setTimeout(90000);
    page.setDefaultTimeout(12000);
    await editFixtureCourse(page);
    await page.getByLabel('课程名称').fill('已发布课程');
    const original = await saveIsolatedCourse(page);
    await page.getByRole('button', { name: '编辑课程', exact: true }).click();
    await page.getByLabel('课程名称', { exact: true }).fill('后续修改');
    const changed = await saveIsolatedCourse(page);
    expect(changed.id).not.toBe(original.id);
    expect((await readIsolatedCourse(page)).name).toBe('后续修改');
    expect((await readIsolatedCourse(page, '/versions/' + original.id)).snapshot.name).toBe('已发布课程');
    await page.getByRole('button', { name: '编辑课程', exact: true }).click();
    const saveJobs = async (method: string) => {
        const result = page.waitForResponse(
            (r) => r.request().method() === method && r.url().includes('/courses/c/assignments'),
        );
        await page.getByRole('button', { name: '保存课程', exact: true }).click();
        expect((await result).status()).toBe(method === 'POST' ? 201 : 200);
        await expect(page.getByRole('heading', { name: '课程详情', level: 1 })).toBeVisible();
    };
    await page.getByRole('button', { name: '新增大作业' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('作业名称').fill('实联作业');
    await dialog.getByLabel('文字要求').fill('初始说明');
    const bytes = Buffer.from('%PDF-1.5\nTest document');
    await dialog.getByLabel('要求 PDF').setInputFiles({ name: '要求.pdf', mimeType: 'application/pdf', buffer: bytes });
    await dialog
        .getByLabel('配套资料')
        .setInputFiles({ name: '资料.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') });
    await dialog.getByRole('button', { name: '应用修改' }).click();
    const panel = page.getByRole('region', { name: '课程大作业' });
    await expect(panel.getByText('初始说明')).toBeVisible();
    expect((await readIsolatedCourse(page, '/assignments')).items).toHaveLength(0);
    await saveJobs('POST');
    await page.getByRole('button', { name: '编辑课程', exact: true }).click();
    await panel.getByRole('button', { name: /^编\s*辑$/ }).click();
    await dialog.getByLabel('文字要求').fill('新说明');
    await dialog.getByRole('button', { name: '应用修改' }).click();
    await expect(panel.getByText('新说明')).toBeVisible();
    expect((await readIsolatedCourse(page, '/assignments')).items[0].description).toBe('初始说明');
    await saveJobs('PUT');
    expect((await readIsolatedCourse(page, '/versions')).items[0].version_id).toBe(changed.id);
    await page.reload();
    await expect(panel.getByText('新说明')).toBeVisible();
    for (const [name, expected] of [
        ['要求.pdf', bytes],
        ['资料.txt', Buffer.from('abc')],
    ] as const) {
        const downloaded = page.waitForEvent('download');
        await panel.getByRole('link', { name }).click();
        expect(await readFile((await (await downloaded).path())!)).toEqual(expected);
    }
});

test('图 3-6 单课 Excel 预检、取消、替换与隔离回读', async ({ page }) => {
    test.setTimeout(90000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await editFixtureCourse(page);
    const before = await readIsolatedCourse(page);
    const history = await readIsolatedCourse(page, '/versions');
    expect(history).toMatchObject({ items: expect.any(Array), next_offset: null });
    const importer = page.getByRole('button', { name: 'Excel 单课导入', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Excel 单课导入' });
    const input = dialog.getByLabel('选择 Excel 文件');
    const check = dialog.getByRole('button', { name: '预检文件' });
    const next = dialog.getByRole('button', { name: '下一步' });
    const replace = dialog.getByRole('button', { name: '替换当前课程章节' });
    await importer.click();
    await expect(check).toBeDisabled();
    await input.setInputFiles({ name: '无效.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(30) });
    await check.click();
    await expect(dialog.getByRole('alert')).toContainText(/Excel格式错误|工作簿|文件/);
    await expect(next).toBeDisabled();
    await dialog.getByRole('button', { name: '重新选择' }).click();
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('link', { name: '下载模板' }).click();
    const template = await downloading;
    expect(template.suggestedFilename()).toBe('单课章节导入模板.xlsx');
    const workbook = {
        name: template.suggestedFilename(),
        mimeType: 'application/octet-stream',
        buffer: await readFile(await template.path()),
    };
    async function prepare() {
        await input.setInputFiles(workbook);
        await check.click();
        await expect(dialog.getByText('示例章节', { exact: true })).toBeVisible();
        await expect(dialog.getByRole('cell', { name: '2', exact: true })).toBeVisible();
        await next.click();
        await expect(dialog.getByRole('radio', { name: '追加章节' })).toBeChecked();
        await dialog.getByRole('radio', { name: '替换已有章节' }).check();
        await expect(dialog.getByText(/将移除 1 个原章节/)).toBeVisible();
    }
    await prepare();
    await dialog.getByRole('button', { name: '取消导入' }).click();
    expect(await readIsolatedCourse(page)).toEqual(before);
    await importer.click();
    await prepare();
    await replace.click();
    await page.getByRole('button', { name: '确认替换' }).click();
    await expect(dialog).toBeHidden();
    expect(await readIsolatedCourse(page)).toEqual(before);
    await expect(page.getByLabel('课程名称', { exact: true })).toHaveValue(before.name);
    await expect(page.getByLabel('第 1 章 第 1 项预计完成时长')).toHaveValue('35');
    const minutes = page.getByLabel('第 1 章 第 2 项预计完成时长');
    await expect(minutes).toHaveValue('');
    await minutes.fill('45');
    const saved = await saveIsolatedCourse(page);
    expect(saved.payload.chapters[0].tasks[1].task_id).toBeFalsy();
    const after = await readIsolatedCourse(page);
    expect(after.name).toBe(before.name);
    expect(after.chapters).toHaveLength(1);
    expect(after.chapters[0].description).toBe('保留的本章要点');
    expect(after.chapters[0].reference_links).toEqual(before.chapters[0].reference_links);
    expect(after.chapters[0].reference_links).toHaveLength(1);
    expect(after.chapters[0]).toMatchObject({
        chapter_id: 'one',
        name: '示例章节',
        tasks: [
            { task_id: 'same', name: '阅读章节材料', estimated_minutes: 35 },
            { name: '完成本章练习', estimated_minutes: 45 },
        ],
    });
    expect(after.chapters[0].tasks[1].task_id).toBeTruthy();
    expect(after.chapters[0].tasks[1].task_id).not.toBe('changed');
    const versions = await readIsolatedCourse(page, '/versions');
    expect(versions.items).toHaveLength(history.items.length + 1);
    expect(versions.items[0].version_id).toBe(saved.id);
    expect(versions.items.slice(1)).toEqual(history.items);
    await page.reload();
    await page.getByRole('button', { name: '编辑课程', exact: true }).click();
    await expect(page.getByLabel('第 1 章 第 2 项预计完成时长')).toHaveValue('45');
    await expect(page.getByText('示例章节', { exact: true }).first()).toBeVisible();
    // 一旦内容可用，删除其中的任务应得到明确反馈，不能误报成功或继续写入。
    const task = page.getByRole('checkbox', { name: '选择第 2 项任务', exact: true });
    await task.check();
    await page.getByRole('button', { name: '删除任务', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '确认删除' }).click();
    const writes: number[] = [];
    page.on('response', (r) => {
        if (r.request().method() !== 'GET' && new URL(r.url()).pathname.startsWith('/api/auth/learning/'))
            writes.push(r.status());
    });
    await page.getByRole('button', { name: '保存课程', exact: true }).click();
    await expect(page.locator('.ce-feedback')).toContainText('已发布的课程正在使用此任务，无法删除。');
    await expect(page.locator('.ce-feedback')).not.toContainText('版本');
    expect(writes).toEqual([409]);
    expect(await readIsolatedCourse(page)).toEqual(after);
    expect(await readIsolatedCourse(page, '/versions')).toEqual(versions);
    expect(errors).toEqual([]);
});

// 图 3-4 从当前路线进入课程。后台只在管理员保存路线草稿、确认发布时分别移动两处引用。
test('工程制图从三章改为四章，课程保存、路线草稿和重新发布独立生效', async ({ page }) => {
    test.setTimeout(90000);
    page.setDefaultTimeout(9000);
    await editFixtureCourse(page);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const dialog = page.getByRole('dialog').last();
    async function addChapter(name: string) {
        await button('新增章节').click();
        await dialog.getByLabel('章节名称').fill(name);
        await dialog.getByRole('button', { name: '确定', exact: true }).click();
        await expect(dialog).toBeHidden();
        await expect(page.getByRole('heading', { level: 1, name: '章节编辑' })).toBeVisible();
        await button('返回课程').click();
        await expect(page.getByRole('heading', { level: 1, name: '课程编辑' })).toBeVisible();
    }
    await page.getByLabel('课程名称', { exact: true }).fill('工程制图');
    await addChapter('第三章基础');
    const initial = await saveIsolatedCourse(page);
    expect(initial.draft.chapters).toHaveLength(3);
    const path = '/api/auth/learning/routes';
    async function routeData(suffix: string, body?: object) {
        const result = await page.evaluate(
            async ({ url, body }) => {
                const res = await fetch(
                    url,
                    body
                        ? {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify(body),
                          }
                        : { cache: 'no-store' },
                );
                return { status: res.status, content: await res.json() };
            },
            { url: path + suffix, body },
        );
        expect({ status: result.status, detail: result.content.detail }).toEqual({
            status: body && !suffix ? 201 : 200,
            detail: undefined,
        });
        return result.content;
    }
    const route = await routeData('', {
        name: '三维制图',
        description: '制图基础',
        period: '2026-2027',
        stages: [{ level: '初阶', courses: [{ course_id: 'c', course_version_id: initial.id }] }],
    });
    const base = '/' + encodeURIComponent(route.route_id);
    const roster = await routeData(base + '/recipients');
    await routeData(base + '/publish', { expected_updated_at: route.updated_at, expected_revision: roster.revision });
    const published = async () => (await routeData(base + '/release')).snapshot.stages[0].courses[0].course_version_id;
    const draft = async () => (await routeData(base)).stages[0].courses[0].course_version_id;
    expect(await published()).toBe(initial.id);
    expect(await draft()).toBe(initial.id);
    const requests: string[] = [];
    page.on('request', (request) => {
        const pathname = new URL(request.url()).pathname;
        if (request.method() !== 'GET' && pathname.startsWith('/api/auth/learning/'))
            requests.push(request.method() + ' ' + pathname.slice('/api/auth/learning/'.length));
    });
    await page.goto('/learning/routes');
    const state = page.locator('.lr-draft-state');
    await expect(state).toHaveText('已发布');
    await button('编辑路线').click();
    await button('编辑课程').click();
    await expect(page.getByLabel('课程名称', { exact: true })).toHaveValue('工程制图');
    await addChapter('第四章投影');
    expect(requests).toEqual([]);
    const updated = await saveIsolatedCourse(page);
    expect(updated.draft.chapters).toHaveLength(4);
    expect(updated.id).not.toEqual(initial.id);
    await button('返回学习路线').click();
    await expect(page.locator('.lr-board:visible').getByText('第四章投影')).toBeVisible();
    await expect(button('保存草稿')).toBeEnabled();
    await expect(button('重新发布')).toBeDisabled();
    await expect(button('重新发布')).toHaveAttribute('title', '请先保存路线草稿。');
    await expect(state).toHaveText('已发布');
    expect(requests).toEqual(['PUT courses/c/draft', 'POST courses/c/versions']);
    expect(await draft()).toBe(initial.id);
    expect(await published()).toBe(initial.id);
    await button('保存草稿').click();
    await expect(page.getByText('路线草稿已保存。')).toBeVisible();
    await expect(state).toHaveText('已发布 · 草稿待发布');
    expect(await draft()).toBe(updated.id);
    expect(await published()).toBe(initial.id);
    expect(requests.slice(2)).toEqual(['PUT routes' + base + '/draft']);
    await button('退出').click();
    await button('重新发布').click();
    await dialog.getByRole('button', { name: /确认.*发布/ }).click();
    await expect(page.getByText('学习路线已发布。')).toBeVisible();
    await expect(state).toHaveText('已发布');
    expect(requests.slice(3)).toEqual(['POST routes' + base + '/publish']);
    expect(await published()).toBe(updated.id);
    const snapshot = async (id: string) => (await readIsolatedCourse(page, '/versions/' + id)).snapshot.chapters;
    expect(await snapshot(initial.id)).toHaveLength(3);
    const chapters = await snapshot(updated.id);
    expect(chapters).toHaveLength(4);
    expect(chapters[3].name).toBe('第四章投影');
});
