// 覆盖适用成员筛选、转入、移出与整份名单的并发校验。
import { expect, test, type Page, type Route } from './isolatedTest';
import {
    button,
    mockLearningApi,
    routesUrl,
    firstRouteKey,
    routePath,
    rosterRevision,
    savedStamp,
    routeName,
} from './learningApi';

async function openMembers(page: Page, { size = 4, live = false, readOnly = false, conflict = false } = {}) {
    const students = Array.from({ length: Math.max(31, size + 2) }, (_, i) => ({
        student_id: 's' + i,
        account: String(20230001 + i),
        name: i < size ? '已分配' + i : '候选' + i,
        route_id: i < size ? 'route-1' : i === 7 ? 'route-2' : null,
        route_name: i < size ? routeName : i === 7 ? '原路线' : null,
        school: i % 2 ? '深圳大学' : '南方科技大学',
        grade: '2023',
        identities: ['student'],
        department: '工程部',
        camp_departments: ['2026 年训练营'],
    }));
    const members = students.map((row) => ({
        ...row,
        account_id: row.student_id,
        username: row.account,
        affiliations: ['association', 'camp'],
        major: '医学',
        roles: ['student'],
    }));
    const taken = () => students.filter((row) => row.route_id === 'route-1');
    let revision = rosterRevision;
    const distribution = () => ({ revision, students: taken(), published_at: live ? savedStamp : null });
    function list<T>(r: Route, data: T[], key: string) {
        const q = new URL(r.request().url()).searchParams;
        const start = Number(q.get('offset'));
        const end = start + Number(q.get('limit') || 100);
        return r.fulfill({ json: { [key]: data.slice(start, end), next_offset: end < data.length ? end : null } });
    }
    const api = await mockLearningApi(page, {
        'GET /api/auth/learning/capabilities': (r) => r.fulfill({ json: { can_write_routes: !readOnly } }),
        'GET /api/auth/learning/students': (r) => list(r, students, 'students'),
        'GET /api/auth/members': (r) => list(r, members, 'items'),
        [firstRouteKey + '/recipients']: (r) => r.fulfill({ json: distribution() }),
        ['PUT ' + routePath + '/recipients']: (r) => {
            if (conflict) {
                conflict = false;
                students[4].route_id = 'route-2';
                students[4].route_name = '原路线';
                revision = 'changed';
                return r.fulfill({ status: 409, json: { detail: '名单状态已变化' } });
            }
            const body = r.request().postDataJSON();
            for (const student of students) {
                if (body.student_ids.includes(student.student_id)) {
                    student.route_id = 'route-1';
                    student.route_name = routeName;
                } else if (student.route_id === 'route-1') {
                    student.route_id = null;
                    student.route_name = null;
                }
            }
            revision = 'saved';
            return r.fulfill({ json: distribution() });
        },
    });
    await page.goto(routesUrl);
    await page.getByRole('button', { name: /适用成员/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: '适用成员' })).toBeVisible();
    await expect(page.locator('.rm-footer b').first()).toHaveText(String(size));
    const row = (name: string) =>
        page.getByRole('row').filter({ has: page.getByRole('checkbox', { name: '选择' + name, exact: true }) });
    const change = (name: string, action: string) =>
        row(name).getByRole('button', { name: action, exact: true }).click();
    const counts = page.locator('.rm-footer b');
    return { ...api, row, change, counts };
}
test('名单按 20 条分页，4 加 2 减 1 为 5，来源切换保留草稿，取消不写入', async ({ page }) => {
    const api = await openMembers(page);
    const body = page.locator('.rm-table tbody tr');
    await expect(body).toHaveCount(20);
    await button(page, '下一页').click();
    await expect(body).toHaveCount(11);
    await expect(body.first().locator('td').nth(1)).toHaveText('21');
    await button(page, '上一页').click();
    await expect(api.row('候选7').getByRole('checkbox')).toBeDisabled();
    await api.change('已分配0', '移出');
    await api.change('已分配0', '撤销');
    await expect(button(page, '保存名单')).toBeDisabled();
    await api.change('已分配0', '移出');
    for (const n of ['候选4', '候选5']) await api.row(n).getByRole('checkbox').check();
    await button(page, '批量转入').click();
    await button(page, '卓工训练营成员').click();
    await button(page, '待变更成员').click();
    await expect(api.counts).toHaveText(['4', '+2', '-1', '5']);
    await expect(body).toHaveCount(3);
    await button(page, '保存名单').click();
    const review = page.getByRole('dialog', { name: '确认保存名单' });
    await expect(review.getByText('移出', { exact: true })).toHaveCount(1);
    await expect(review.getByText('转入', { exact: true })).toHaveCount(2);
    await expect(review.getByText('未分配', { exact: true })).toHaveCount(2);
    await button(page, '取消').click();
    expect(api.writes).toEqual([]);
    await button(page, '保存名单').click();
    await button(page, '确认保存').click();
    await expect(page.getByRole('button', { name: /适用成员.*5人/ })).toBeVisible();
    expect(api.writes).toEqual([
        {
            key: 'PUT ' + routePath + '/recipients',
            payload: {
                student_ids: ['s1', 's2', 's3', 's4', 's5'],
                expected_revision: rosterRevision,
                expected_assignments: { s4: null, s5: null },
            },
        },
    ]);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});
test('跨路线转入仅影响勾选成员，确认展示原路线、目标和进度影响', async ({ page }) => {
    const api = await openMembers(page, { live: true });
    await page.getByLabel('搜索姓名或账号').fill('候选7');
    await page.getByRole('checkbox', { name: '全选本页' }).check();
    await button(page, '批量转入').click();
    await button(page, '保存名单').click();
    const review = page.getByRole('dialog');
    for (const text of [routeName, '原路线', '已有学习进度保留']) await expect(review).toContainText(text);
    expect(api.writes).toEqual([]);
    await button(page, '确认转入并保存').click();
    await expect(page.getByRole('button', { name: /适用成员.*5人/ })).toBeVisible();
    expect(api.writes).toHaveLength(1);
    expect(api.writes[0].payload).toMatchObject({ expected_assignments: { s7: 'route-2' } });
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});
test('名单 409 后回读只保留归属未变化的意图，重复点击只提交一次', async ({ page }) => {
    const api = await openMembers(page, { conflict: true });
    for (const n of ['候选4', '候选5']) await api.change(n, '转入');
    await button(page, '保存名单').click();
    await button(page, '确认保存').evaluate((b: HTMLButtonElement) => {
        b.click();
        b.click();
    });
    await button(page, '重新读取').click();
    await expect(api.counts).toHaveText(['4', '+1', '0', '5']);
    expect(api.writes).toHaveLength(1);
    await button(page, '保存名单').click();
    await button(page, '确认保存').click();
    await expect(page.getByRole('button', { name: /适用成员.*5人/ })).toBeVisible();
    expect(api.writes[1].payload).toMatchObject({ expected_revision: 'changed', expected_assignments: { s5: null } });
});
test('名单超 500 人时不截断也不提交', async ({ page }) => {
    const api = await openMembers(page, { size: 499 });
    await page.getByLabel('搜索姓名或账号').fill('候选');
    await page.getByRole('checkbox', { name: '全选本页' }).check();
    await button(page, '批量转入').click();
    await expect(api.counts.last()).toHaveText('501');
    await expect(page.getByText('每条路线最多 500 人')).toBeVisible();
    await expect(button(page, '保存名单')).toBeDisabled();
    await api.change('候选500', '撤销');
    await expect(api.counts.last()).toHaveText('500');
    await expect(button(page, '保存名单')).toBeEnabled();
    expect(api.writes).toEqual([]);
    expect(api.unexpected).toEqual([]);
});
test('只读路线不请求写权限专用候选', async ({ page }) => {
    const api = await openMembers(page, { readOnly: true });
    await expect(button(page, '保存名单')).toBeDisabled();
    expect(api.requests).not.toContain('GET /api/auth/learning/students');
    expect(api.writes).toEqual([]);
    expect(api.unexpected).toEqual([]);
});
