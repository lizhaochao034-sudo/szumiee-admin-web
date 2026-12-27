// 使用正式路线路由与独占 PostgreSQL 验证浏览器提交和回读。
import { test, expect, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';

const fixture = String.raw`
import importlib, os, socket, sys, threading
sys.path.insert(0, 'tests')
from postgres_fixture import run_isolated
import uvicorn
case = importlib.import_module(sys.argv[1] + '_postgres')
original = case.request
apps = []
def capture(app, *args, **kwargs):
    apps[:] = [app]
    return original(app, *args, **kwargs)
case.request = capture
def serve(db):
    case.scenario(db)
    app = apps[0]
    if sys.argv[1] == 'route_workflow':
        db.execute("DELETE FROM zg.admin_route_archive")
        db.execute("UPDATE zg.route SET status='draft', updated_at='2026-12-01T00:00:00Z'")
    sock = socket.socket()
    sock.bind(('127.0.0.1', 0))
    sock.listen(32)
    server = uvicorn.Server(uvicorn.Config(app, log_level='error'))
    def close():
        sys.stdin.buffer.read()
        server.should_exit = True
    threading.Thread(target=close, daemon=True).start()
    print(sock.getsockname()[1], flush=True)
    server.run(sockets=[sock])
run_isolated(serve)
`;

async function useFixture(page: Page, name: string, work: () => Promise<void>) {
    const cwd = resolve(process.env['ADMIN_API_DIR'] ?? '../admin-backend');
    const child = spawn(resolve(cwd, '.venv/bin/python'), ['-u', '-c', fixture, name], { cwd });
    const ended = once(child, 'exit');
    child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    const lines = createInterface({ input: child.stdout });
    const port = Number((await once(lines, 'line'))[0]);
    try {
        await page.route('**/api/auth/**', async (route) => {
            const path = new URL(route.request().url());
            if (path.pathname === '/api/auth/me') {
                await route.fulfill({
                    json: {
                        id: 'operator',
                        role: 'super_admin',
                        name: '验收管理员',
                        write_capabilities: { business_admin: true },
                    },
                });
            } else if (route.request().method() === 'GET') {
                const id = name === 'route_match' ? 'existing' : 'camp/r';
                const draft = {
                    route_id: id,
                    name: '测试路线',
                    description: '',
                    period: '2026',
                    status: 'draft',
                    updated_at: '2026-12-01T00:00:00Z',
                    stages: [],
                };
                const body = path.pathname.endsWith('capabilities')
                    ? { can_write_routes: true, can_create_course: true }
                    : path.pathname.endsWith('/routes')
                      ? { items: [draft], next_offset: null }
                      : path.pathname.endsWith('/courses')
                        ? { items: [], next_offset: null }
                        : path.pathname.endsWith('/recipients')
                          ? { students: [], revision: 'roster', published_at: null }
                          : draft;
                await route.fulfill({ json: body });
            } else {
                const target = 'http://127.0.0.1:' + port + path.pathname + path.search;
                const response = await route.fetch({
                    url: target,
                    headers: {
                        ...route.request().headers(),
                        origin: 'http://127.0.0.1:5173',
                    },
                });
                await route.fulfill({ response });
            }
        });
        await work();
    } finally {
        child.stdin.end();
        await ended;
    }
}

// V21 已取消匹配工具栏，原 #71、#72 的契约检查只在回环接口上保留。
async function verifyIsolatedPost(page: Page, path: string, body: object, status: number) {
    const result = await page.evaluate(
        async ({ path, body }) => {
            const response = await fetch('/api/auth/learning/' + path, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            return { status: response.status, data: await response.json() };
        },
        { path, body },
    );
    expect(result.status).toBe(status);
    return result.data;
}

test('路线页不再显示匹配菜单，错配回执有效，归档提交原因及当前更新时间', async ({ page }) => {
    await useFixture(page, 'route_workflow', async () => {
        await page.goto('/learning/routes');
        const remove = page.getByRole('button', { name: '删除路线', exact: true });
        await expect(remove).toBeEnabled();
        await expect(page.getByRole('button', { name: /更多|匹配检查/ })).toHaveCount(0);
        const feedback = await verifyIsolatedPost(
            page,
            'route-match-feedback',
            { route_id: 'camp/r', student_id: 'student', reason: '请核对适用名单' },
            201,
        );
        expect(feedback.feedback_id).toBeTruthy();
        await remove.click();
        const dialog = page.getByRole('dialog', { name: '删除整条学习路线' });
        const confirm = dialog.getByRole('button', { name: '确认删除路线' });
        await expect(confirm).toBeDisabled();
        await dialog.getByLabel('归档原因').fill('训练期次结束');
        const archived = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/archive'));
        await confirm.click();
        const response = await archived;
        expect(response.status()).toBe(200);
        expect(response.request().postDataJSON()).toEqual({
            reason: '训练期次结束',
            expected_updated_at: '2026-12-01T00:00:00Z',
        });
        expect(await response.json()).toMatchObject({
            route_id: 'camp/r',
            status: 'archived',
            archived_at: expect.any(String),
        });
        await expect(dialog).toBeHidden();
    });
});

test('路线界面不显示试算，原只读接口仍区分院校命中和未找到账号', async ({ page }) => {
    await useFixture(page, 'route_match', async () => {
        await page.goto('/learning/routes');
        await expect(page.getByText('测试路线', { exact: true }).first()).toBeVisible();
        await expect(page.getByRole('button', { name: /匹配检查|试算/ })).toHaveCount(0);
        const preview = await verifyIsolatedPost(
            page,
            'route-matches/preview',
            {
                student_ids: ['a', 'missing'],
                candidates: [{ key: 'x', route_id: 'existing', schools: ['甲校'], priority: 10 }],
            },
            200,
        );
        expect(preview.items).toMatchObject([
            { student_id: 'a', result: 'matched', selected_key: 'x', matching_keys: ['x'] },
            { student_id: 'missing', result: 'not_found', selected_key: null },
        ]);
    });
});
