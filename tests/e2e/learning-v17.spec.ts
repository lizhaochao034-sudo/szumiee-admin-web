// 学习情况 V17 的授权读取、筛选、同课配对与页内选择。
import { expect, test, type Page } from './isolatedTest';
import {
    filterRoster,
    enrichStudent,
    memberSummary,
    listFilters,
    progressKey,
    type InsightRow,
} from '../../src/features/learning-progress/insights/rosterModel';
import { groupRows, groupView, groupStatuses } from '../../src/features/learning-progress/insights/groupModel';
import {
    matchingFacts,
    courseFacts,
    type LearningFacts,
} from '../../src/features/learning-progress/insights/courseFacts';
import { profileScope } from '../../src/features/learning-progress/insights/profileModel';
import { parseAudit } from '../../src/features/learning-progress/courseAudit';

const path = '/learning/progress';
const api = '/api/auth/learning/progress/';
const student = {
    id: 'm0',
    name: '李四',
    account: 'T1000',
    training: 'active' as const,
    school: '深圳大学',
    grade: '2026',
    routeId: 'r1',
    route: '培养路线',
    routePublished: true,
    currentCourseId: 'c3',
    currentCourse: '第三门',
    tutor: '助教甲',
    stage: '初阶',
    department: '硬件部',
    identities: ['student', 'ta'],
    percent: 53,
};
const active = Array.from({ length: 24 }, (_, i) => ({
    ...student,
    id: 'm' + i,
    name: i ? '学员' + i : '李四',
    account: 'T' + (1000 + i),
    school: i > 19 ? '测试大学' : student.school,
}));
const learners = [
    ...active,
    active[0],
    { ...student, id: 'other', name: '其他路线', routeId: 'r2', route: '方向二' },
    { ...student, id: 'out', name: '已退学员', training: 'withdrawn' },
    { ...student, id: 'out2', name: '其他路线已退', routeId: 'r2', route: '方向二', training: 'withdrawn' },
    { ...student, id: 'none', name: '未分配学员', routeId: null, route: null, routePublished: false },
];
const courses = ['第一门', '第二门', '第三门', '第四门', '电路', '编程', '应用'].map((name, i) => ({
    name,
    course_id: 'c' + (i + 1),
    route_id: 'r1',
    route_name: student.route,
    stage: i < 4 ? '初阶' : '中阶',
    version_id: 'v' + (i + 1),
}));
const people = active.map((r) => ({ account_id: r.id, username: r.account, name: r.name, percent: 53 }));
function progress(course: string, school: string | null) {
    const expected = people.filter((_, i) => !school || active[i].school === school);
    const first = Number(course.slice(1)) <= 3;
    const learning = first ? expected : [];
    return {
        expected: expected.length,
        learning: learning.length,
        completed: 0,
        completion_percent: expected.length ? 0 : null,
        groups: { expected, learning, completed: [], not_started: first ? [] : expected, unknown: [], history: [] },
    };
}
async function prepare(page: Page) {
    const reads: string[] = [];
    await page.route('**/api/auth/me', (route) =>
        route.fulfill({ json: { id: 'qa', role: 'admin', name: '测试管理员' } }),
    );
    await page.route('**' + api + 'students?*', (route) => {
        const offset = Number(new URL(route.request().url()).searchParams.get('offset'));
        reads.push('students' + offset);
        return route.fulfill({
            json: { items: offset ? learners.slice(16) : learners.slice(0, 16), next_offset: offset ? null : 16 },
        });
    });
    await page.route('**' + api + 'released-course-stats*', (route) => {
        const q = new URL(route.request().url()).searchParams;
        reads.push('stats');
        const items = courses
            .filter((c) => c.route_id === q.get('route_id'))
            .map((c) => ({ ...c, ...progress(c.course_id, q.get('school')) }));
        return route.fulfill({ json: { learning: 24, courses: items } });
    });
    await page.route('**' + api + 'released-course-audit?*', (route) => {
        const q = new URL(route.request().url()).searchParams;
        reads.push(q.get('version_id')!);
        return route.fulfill({ json: progress(q.get('course_id')!, q.get('school')) });
    });
    return reads;
}
test('M06/07 同课助教配对、同一学员只出现一次、命中项排前、进度缺数', () => {
    const row: InsightRow = {
        student,
        courses: [
            { id: '1', name: '第一门', tutor: '甲' },
            { id: '2', name: '第二门', tutor: '乙' },
            { id: '3', name: '第三门', tutor: '乙' },
        ],
    };
    const match = (params: string) => filterRoster([row], 't1000', listFilters(new URLSearchParams(params)));
    expect(match('course=第一门&tutor=乙')).toEqual([]);
    expect(match('course=第一门&tutor=甲')).toHaveLength(1);
    expect(match('course=第二门&course=第三门&tutor=乙')).toHaveLength(1);
    expect(match('course=第三门&tutor=乙')[0].courses.map((c) => c.id)).toEqual(['3', '1', '2']);
    expect(match('identity=ta&identity=student&department=硬件部')).toHaveLength(1);
    expect(
        [undefined, { count: 0, done: 0 }, { count: 3, done: 0 }, { count: 201, done: 200 }, { count: 1, done: 1 }].map(
            progressKey,
        ),
    ).toEqual(['unknown', 'unknown', '0', '1', '100']);
    const result = progress('c1', null);
    expect(() => parseAudit({ ...result, groups: { ...result.groups, unknown: [people[0]] } })).toThrow();
    expect(() => parseAudit({ ...result, groups: { ...result.groups, learning: null } })).toThrow();
});

test('M01/02/10 单切阶段不推表、不触发请求，翻页、清空与扩展范围按本页生效', async ({ page }) => {
    const reads = await prepare(page);
    await page.goto(path);
    const list = page.locator('.li-roster');
    const all = list.getByRole('checkbox', { name: '全选本页' });
    const first = list.getByRole('checkbox', { name: '选择李四' });
    await expect(list.getByText('展开其余 1 门')).toHaveCount(20);
    await expect(page.locator('.li-members strong')).toHaveText(/25\s*人/);
    await expect(page.locator('.li-course-grid article')).toHaveCount(4);
    await expect(list.getByRole('status')).toContainText('24');
    await first.press('Space');
    await expect(all).toHaveJSProperty('indeterminate', true);
    await expect(list.getByText(/本页已选/)).toContainText('1');
    const top = () =>
        list.evaluate((el) => el.getBoundingClientRect().top + el.closest('[data-admin-scroll]')!.scrollTop);
    const y = await top();
    const total = reads.length;
    await page.getByRole('combobox', { name: '课程阶段' }).click();
    await page.locator('.ant-select-item-option').getByText('中阶', { exact: true }).click();
    await expect(page.locator('.li-course-grid article')).toHaveCount(3);
    await expect(first).toBeChecked();
    expect(Math.abs((await top()) - y)).toBeLessThanOrEqual(1);
    expect(reads).toHaveLength(total);
    await all.check();
    await expect(list.getByText(/本页已选/)).toContainText('20');
    await all.uncheck();
    await expect(list.getByText('批量导出')).toHaveCount(0);
    await first.check();
    await page.getByRole('button', { name: '下一页' }).click();
    await expect(list.getByRole('link')).toHaveCount(4);
    await expect(list.getByText('批量导出')).toHaveCount(0);
    await all.check();
    await expect(list.getByText(/本页已选/)).toContainText('4');
    await list.getByText('含未分配及已退出').click();
    await expect(list.getByRole('status')).toContainText('26');
    await page.getByRole('button', { name: '下一页' }).click();
    await expect(list.getByRole('checkbox', { name: '选择未分配学员' })).toBeDisabled();
    await expect(list.getByText('其他路线已退')).toHaveCount(0);
    await list.getByRole('searchbox', { name: '搜索成员' }).fill('未分配学员');
    await expect(all).toBeDisabled();
    await list.getByRole('button', { name: '清空筛选' }).click();
    await expect(list.getByRole('status')).toContainText('24');
    await expect(list.getByRole('link')).toHaveCount(20);
    expect(reads).toHaveLength(total);
});

test('M05/06/09/12 旧条件、无效路线提示、院校边界、展开和卡片焦点', async ({ page }) => {
    const reads = await prepare(page);
    await page.goto(path + '?route=bad&school=测试大学&grade=2026');
    const list = page.locator('.li-roster');
    await expect(list.getByRole('status')).toContainText('4');
    await expect(list.getByText(/原路线已失效/)).toBeVisible();
    await list.getByRole('button', { name: '清空筛选' }).click();
    await expect(list.getByRole('status')).toContainText('24');
    await list.getByRole('button', { name: '更多名单筛选' }).click();
    const modal = page.getByRole('dialog', { name: '名单筛选' });
    await expect(modal.getByRole('button', { name: '筛选年级' })).toBeVisible();
    await modal.getByRole('button', { name: '筛选学校' }).click();
    await page.getByRole('button', { name: '学校筛选选项' }).click();
    await page.getByRole('checkbox', { name: '深圳大学' }).check();
    await page.locator('.filter-actions .ant-btn-primary').click();
    await page.keyboard.press('Escape');
    await expect(list.getByRole('status')).toContainText('20');
    await list.getByRole('button', { name: '清空筛选' }).click();
    await page.getByRole('combobox', { name: '统计院校' }).click();
    await page.getByRole('option', { name: '测试大学' }).click();
    await expect(list.getByRole('status')).toContainText('4');
    await expect(list.locator('.li-course-line [data-gap=course]')).toHaveCount(8);
    const row = list.locator('tbody tr').first();
    await row.getByText(/展开其余/).click();
    await expect(row.locator('[data-gap=course]')).toHaveText(['第一门', '第二门', '第三门']);
    await expect(row.locator('[data-gap=tutor]')).toHaveText(['—', '—', '助教甲']);
    await row.getByText('收起').click();
    await page.getByRole('button', { name: '筛选在学课程' }).click();
    await page.getByRole('button', { name: '在学课程筛选选项' }).click();
    await page.getByRole('checkbox', { name: '第三门' }).check();
    await page.locator('.filter-actions .ant-btn-primary').click();
    await expect(row.locator('[data-gap=course]').first()).toHaveText('第三门');
    await list.getByRole('searchbox', { name: '搜索成员' }).fill('t1023');
    await expect(list.getByRole('link')).toHaveCount(1);
    await list.getByRole('button', { name: '清空筛选' }).click();
    await expect(list.getByRole('status')).toContainText('4');
    await expect(page.locator('.li-members strong')).toHaveText(/25\s*人/);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(list.locator('table')).toHaveCount(0);
    await expect(list.getByRole('link')).toHaveCount(4);
    await list.getByRole('link').last().click({ trial: true });
    expect(reads.filter((x) => x.startsWith('students'))).toEqual(['students0', 'students16']);
});

function profileFor(id: string) {
    const item = active.find((row) => row.id === id) ?? student;
    return {
        ...item,
        id,
        courses: courses.map((c, index) => ({
            id: c.course_id,
            name: c.name,
            versionId: c.version_id,
            version: 1,
            tutor: '助教甲',
            state: index === 1 ? 'completed' : index === 2 ? 'learning' : 'not-started',
            percent: index === 1 ? 100 : 0,
            required: { count: 11, done: 5 },
            total: { count: 12, done: 5 },
            chapters: [
                {
                    id: 'ch1',
                    name: '实验任务',
                    accessible: index === 2,
                    tasks: [{ id: 'task1', name: '上传记录', done: false, requirement: 'optional', counts: false }],
                },
            ],
        })),
        badges: [{ id: 'a', name: '实例徽章', earnedAt: '2026-12-01T12:00:00Z', description: '初次学习' }],
        events: Array.from({ length: 30 }, (_, i) => ({
            id: 'ev' + i,
            at: new Date(1700000000000 + i * 10000000).toISOString(),
            label: '事件' + i,
            actor: '测试员',
        })),
    };
}

test('G01/02/04/06 M11 群体查询独立、共享读取、状态快捷项、第二页返回与失效定位', async ({ page }) => {
    const queries = await prepare(page);
    await page.route('**' + api + 'students/m*', (route) =>
        route.fulfill({ json: profileFor(route.request().url().split('/').at(-1)!) }),
    );
    await page.goto(path + '?route=r1&rosterPage=2&previewStage=中阶&q=T10');
    const main = page.locator('.li-roster');
    const check = main.getByRole('checkbox', { name: '选择学员21' });
    await expect(main.getByText(/展开其余/)).toHaveCount(4);
    await check.check();
    await main
        .getByText(/展开其余/)
        .nth(1)
        .click();
    const into = page.getByRole('button', { name: '查看群体学习进度' });
    const count = queries.length;
    await into.click();
    await expect(page.getByRole('heading', { name: '群体学习进度' })).toBeVisible();
    await page.locator('.li-stage-jumps button').last().click();
    await expect(page.locator('.li-stage').last()).toBeFocused();
    const card = page.locator('.li-group-course').first();
    const list = page.locator('.li-group-list');
    await card.getByRole('button', { name: /已结课/ }).click();
    await expect(list.getByText('暂无匹配学员')).toBeVisible();
    await card.getByRole('button', { name: /学习中/ }).click();
    await expect(list.getByRole('status')).toContainText('24');
    await expect(list.getByRole('button', { name: /待汇报/ })).toBeDisabled();
    await list.getByRole('searchbox').fill('李四');
    await expect(list.getByRole('link')).toHaveCount(1);
    await page.locator('.li-group-course').nth(2).getByText('查看名单').click();
    await expect(list.getByRole('searchbox')).toHaveValue('');
    await expect(list.getByRole('button', { name: /全部/ })).toHaveAttribute('aria-pressed', 'true');
    await list.getByRole('button', { name: '筛选学校' }).click();
    await page.getByRole('button', { name: '学校筛选选项' }).click();
    await page.getByRole('checkbox', { name: '测试大学' }).check();
    await page.locator('.filter-actions .ant-btn-primary').click();
    await expect(list.getByRole('link')).toHaveCount(4);
    await expect(list.getByRole('heading')).toContainText('应学 24 人');
    await list.getByRole('button', { name: '清空筛选' }).click();
    await list.getByRole('button', { name: '收起名单' }).click();
    await expect(list).toHaveCount(0);
    await card.getByRole('button', { name: /应学/ }).click();
    await list.getByRole('button', { name: /学习中/ }).click();
    await list.getByRole('button', { name: '下一页' }).click();
    const link = list.getByRole('link', { name: '查看详情 学员22' });
    await expect(link).toBeVisible();
    expect(queries).toHaveLength(count);
    await link.click();
    await page.getByRole('link', { name: '返回群体学习进度' }).click();
    await expect(link).toBeFocused();
    await expect(list.getByRole('button', { name: /学习中/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(list.getByRole('link')).toHaveCount(4);
    await link.click();
    await page.route('**' + api + 'released-course-audit?*', (route) => {
        const result = progress('c1', null);
        const hide = (rows: typeof people) => rows.filter((r) => r.account_id !== 'm22');
        const groups = {
            ...result.groups,
            expected: hide(result.groups.expected),
            learning: hide(result.groups.learning),
        };
        return route.fulfill({ json: { ...result, groups, learning: 23, expected: 23 } });
    });
    await page.route('**' + api + 'released-course-stats*', (route) =>
        route.fulfill({
            json: {
                learning: 24,
                courses: courses.map((c) => ({
                    ...c,
                    learning: 23,
                    expected: 23,
                    completed: 0,
                    completion_percent: 0,
                })),
            },
        }),
    );
    await page.goBack();
    await expect(list.getByRole('link').nth(2)).toBeFocused();
    await expect(page.getByText(/原成员已不在该页/)).toBeVisible();
    await page.getByRole('button', { name: '返回学习情况' }).click();
    await expect(into).toBeFocused();
    await expect(main.getByRole('searchbox')).toHaveValue('T10');
    await expect(check).toBeChecked();
    await expect(main.getByRole('button', { name: '收起' })).toHaveCount(1);
    await expect(page.locator('.li-course-grid article')).toHaveCount(3);
    expect(page.url()).not.toContain('courseGroup=');
});

test('P01/02/04/06/07 完成与必做分数分离，历史版不进入当前分母，动态和徽章可达', async ({ page }) => {
    await prepare(page);
    const detail = profileFor('m0');
    const old = { ...detail.courses[0], versionId: 'original', name: '第一门', state: 'completed', archived: true };
    const unbound = { ...old, version: null, versionId: null, archived: false, name: '旧记录' };
    await page.route('**' + api + 'students/m0', (route) =>
        route.fulfill({ json: { ...detail, courses: [old, ...detail.courses, unbound] } }),
    );
    await page.setViewportSize({ width: 1200, height: 640 });
    await page.goto(path + '/students/m0');
    await expect(page.locator('.li-student-route')).toContainText('1/7');
    await expect(page.locator('.li-study-block').last().locator('.li-record')).toHaveCount(2);
    await expect(page.getByText(/未绑定版本/)).toHaveCount(1);
    const complete = page.locator('.li-record-head').filter({ hasText: '第二门' });
    await expect(complete).toContainText('已完成');
    await expect(complete).toContainText('必做进度 5/11（45%）');
    await complete.click();
    const history = page.locator('.li-record').filter({ has: complete }).locator('.li-history');
    await expect(history.getByText('课程进度 100%', { exact: true })).toBeVisible();
    await expect(history.getByText('任务完成 5/12', { exact: true })).toBeVisible();
    await complete.click();
    await page.getByRole('button', { name: /中阶 0\/3/ }).click();
    await expect(page.locator('[data-study-stage="中阶"] .li-record-head').first()).toBeFocused();
    await page.getByRole('button', { name: '定位在学课程' }).click();
    const current = page.locator('.li-record-head').filter({ hasText: '第三门' });
    await expect(current).toBeFocused();
    await current.click();
    await expect(page.locator('.li-study-task .li-tag')).toHaveText('未完成');
    await expect(page.locator('.li-study-task .li-requirement')).toHaveText('选做');
    const feed = page.locator('.li-events');
    await expect(feed.locator('article').first()).toContainText('事件29');
    await feed.press('End');
    await expect
        .poll(() => feed.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
        .toBeLessThanOrEqual(1);
    const badge = page.getByRole('button', { name: '实例徽章' });
    await badge.click();
    await expect(page.getByRole('dialog')).toContainText('初次学习');
    await page.keyboard.press('Escape');
    await expect(badge).toBeFocused();
});

test('P05 个人详情错误、越权、无数据、重试以及不匹配的账号不会显示其他学员', async ({ page }) => {
    await prepare(page);
    let status = 503;
    await page.route('**' + api + 'students/m*', (route) => {
        const id = route.request().url().split('/').at(-1)!;
        return route.fulfill({ status, json: profileFor(id === 'm1' ? 'm0' : id) });
    });
    await page.goto(path + '/students/m0');
    await expect(page.getByText('学员详情加载失败')).toBeVisible();
    status = 200;
    await page.getByRole('button', { name: /重\s*试/ }).click();
    await expect(page.locator('.li-person h2')).toHaveText('李四');
    await page.goto(path + '/students/m1');
    await expect(page.getByText('学员详情加载失败')).toBeVisible();
    status = 403;
    await page.goto(path + '/students/m2');
    await expect(page.getByText('无权查看该学员')).toBeVisible();
    await expect(page.getByRole('button', { name: '个人导出' })).toHaveCount(0);
    status = 404;
    await page.goto(path + '/students/m3');
    await expect(page.getByText('未找到该学员')).toBeVisible();
    await expect(page.getByText('李四')).toHaveCount(0);
});

// 以可控挂起请求校验快速切换，旧响应不得覆盖当前范围。
test('M04 迟到的课程统计不覆盖后来选中的院校', async ({ page }) => {
    await prepare(page);
    let unblock = () => {};
    const wait = new Promise<void>((resolve) => {
        unblock = resolve;
    });
    let queued = false;
    await page.route('**' + api + 'released-course-stats*', async (route) => {
        const school = new URL(route.request().url()).searchParams.get('school');
        if (school === '深圳大学') {
            queued = true;
            await wait;
        }
        await route.fulfill({
            json: {
                learning: 1,
                courses: [
                    {
                        ...courses[0],
                        version_id: null,
                        name: school || '待切换',
                        expected: 1,
                        completed: 0,
                        learning: 1,
                        completion_percent: 0,
                    },
                ],
            },
        });
    });
    await page.goto(path);
    const select = page.getByRole('combobox', { name: '统计院校' });
    const choose = async (name: string) => {
        await select.click();
        await page.getByRole('option', { name, exact: true }).click();
    };
    await choose('深圳大学');
    await expect.poll(() => queued).toBe(true);
    await choose('测试大学');
    await expect(page.locator('.li-course h3')).toHaveText('测试大学');
    unblock();
    await expect(page.locator('.li-result')).toContainText('4');
    await expect(page.locator('.li-course h3')).toHaveText('测试大学');
});

test('G03 六态必须与 16 名应学成员同版，待核对不转为零，缺人或重复即撤回增强展示', () => {
    const members = people.slice(0, 16);
    const statuses = groupStatuses.flatMap((status, i) => Array.from({ length: [2, 5, 1, 0, 0, 8][i] }, () => status));
    const source = { expected: 16, learning: 5, completed: 8, completion_percent: 50 };
    const course = { ...courses[1], ...source };
    const result = parseAudit({
        ...source,
        groups: {
            expected: members,
            learning: members.slice(2, 7),
            not_started: members.slice(0, 2),
            unknown: [members[7]],
            completed: members.slice(8),
            history: [],
        },
    });
    const facts: LearningFacts[] = members.map((m, i) => ({
        studentId: m.account_id,
        routeId: 'r1',
        courses: [
            {
                courseId: 'c2',
                versionId: 'v2',
                expected: true,
                status: statuses[i],
                tutor: '梁老师',
                required: { done: 8, count: 20 },
                method: i === 8 ? '管理员通过' : undefined,
            },
        ],
    }));
    const lookup = (id: string) => facts.find((f) => f.studentId === id);
    const get = () => groupRows(course, result, active, lookup);
    const view = groupView(get(), new URLSearchParams({ groupStatus: '待汇报' }));
    expect(groupStatuses.map((s) => view.counts.get(s) ?? 0)).toEqual([2, 5, 1, 0, 0, 8]);
    expect(view.visible.map((row) => row.id)).toEqual(['m7']);
    expect(get()[8]).toMatchObject({ method: '管理员通过', required: { done: 8, count: 20 }, status: '已结课' });
    const one = facts[7];
    for (const invalid of [
        { ...one, studentId: 'wrong' },
        { ...one, routeId: 'r2' },
        { ...one, courses: [] },
        { ...one, courses: [one.courses[0], one.courses[0]] },
        { ...one, courses: [{ ...one.courses[0], versionId: 'v1' }] },
        { ...one, courses: [{ ...one.courses[0], required: { done: 21, count: 20 } }] },
        { ...one, courses: [{ ...one.courses[0], expected: false }] },
    ]) {
        facts[7] = invalid;
        expect(get()[7].status).toBe('待核对');
        expect(get().some((r) => r.verified)).toBe(false);
    }
    expect(matchingFacts({ ...student, training: 'withdrawn' }, lookup)).toBeUndefined();
    expect(courseFacts(one, { ...course, version_id: null })).toBeUndefined();
});

test('M06 P03 已授权并行课可核对汇报和助教，个人版本冲突不会覆盖实际进度', () => {
    const releases = courses.map((c) => ({ ...c, expected: 1, learning: 0, completed: 1, completion_percent: 100 }));
    const snapshot: LearningFacts = {
        studentId: student.id,
        routeId: 'r1',
        affiliation: 'camp',
        courses: releases.map((c, i) => ({
            courseId: c.course_id,
            versionId: c.version_id,
            expected: i < 4,
            status: i < 2 ? '已结课' : i === 2 ? '待汇报' : i === 3 ? '学习中' : '未开始',
            tutor: '助教' + i,
            reportRequired: i === 2,
            prerequisites: i === 2 ? ['第一门', '第二门'] : [],
            blockedBy: i >= 4 ? '身份尚未生效' : undefined,
        })),
    };
    const lookup = () => snapshot;
    const row = enrichStudent(student, releases, new Map(), lookup);
    expect(row.courses.map((c) => [c.name, c.tutor, c.status])).toEqual([
        ['第三门', '助教2', '待汇报'],
        ['第四门', '助教3', '学习中'],
    ]);
    expect(row.progress).toEqual({ done: 2, count: 7 });
    expect(memberSummary([student], lookup)).toMatchObject({ camp: 1, association: 0, verified: true });
    const detail = {
        ...student,
        events: [],
        badges: [],
        courses: releases.map((c, i) => ({
            name: c.name,
            id: c.course_id,
            versionId: c.version_id,
            version: 1,
            state: i < 2 ? ('completed' as const) : i < 4 ? ('learning' as const) : ('not-started' as const),
            percent: 30,
            chapters: [],
        })),
    };
    const scope = profileScope(detail, releases, lookup);
    expect(scope.current[2].status).toBe('待汇报');
    expect(scope.current[4].facts?.blockedBy).toBe('身份尚未生效');
    expect(scope.overall).toEqual({ done: 2, count: 7 });
    releases[2].version_id = 'new';
    expect(profileScope(detail, releases, lookup).current[2].facts).toBeUndefined();
    expect(enrichStudent(student, releases, new Map(), lookup).progress).toBeUndefined();
});

// 请求范围和已成功的课程保持不变，避免点击一次重试又读取整页成员。
test('M04 主名单只重试失败课程，保留当前条件，恢复可选成员', async ({ page }) => {
    const reads = await prepare(page);
    const failures = new Set(['v2', 'v4']);
    const attempts: string[] = [];
    await page.route('**' + api + 'released-course-audit?*', (route) => {
        const key = new URL(route.request().url()).searchParams.get('version_id')!;
        attempts.push(key);
        if (failures.delete(key)) return route.fulfill({ status: 503 });
        return route.fallback();
    });
    await page.goto(path + '?q=T1000');
    const roster = page.getByRole('region', { name: '学习情况名单' });
    await expect(roster.getByText(/2 门课程未能核对/)).toBeVisible();
    const target = roster.getByRole('checkbox', { name: '选择李四' });
    await expect(target).toBeDisabled();
    const previous = reads.slice();
    const first = attempts.length;
    await roster.getByRole('button', { name: '重试未核对课程' }).click();
    await expect(target).toBeEnabled();
    await expect(roster.getByText(/未能核对/)).toHaveCount(0);
    await expect(roster.getByRole('searchbox')).toHaveValue('T1000');
    expect(attempts.slice(first).sort()).toEqual(['v2', 'v4']);
    expect(reads.slice(previous.length).sort()).toEqual(['v2', 'v4']);
});

test('M04 G02 缺发布版本与群体统计冲突均重读统计，不循环查错版本', async ({ page }) => {
    const reads = await prepare(page);
    let stats = 0;
    await page.route('**' + api + 'released-course-stats*', (route) => {
        stats++;
        if (stats > 1) return route.fallback();
        return route.fulfill({
            json: {
                learning: null,
                courses: [
                    {
                        ...courses[0],
                        version_id: null,
                        expected: 24,
                        learning: null,
                        completed: null,
                        completion_percent: null,
                    },
                ],
            },
        });
    });
    let stale = true;
    await page.route('**' + api + 'released-course-audit?*', (route) => {
        const query = new URL(route.request().url()).searchParams;
        if (!stale || query.get('version_id') !== 'v1') return route.fallback();
        stale = false;
        return route.fulfill({ json: progress('c1', '测试大学') });
    });
    await page.goto(path);
    const roster = page.getByRole('region', { name: '学习情况名单' });
    await expect(roster.getByText(/缺少发布版本/)).toBeVisible();
    await roster.getByRole('button', { name: '刷新发布统计' }).click();
    await expect(roster.getByText(/发布统计与名单人数已变化/)).toBeVisible();
    await page.getByRole('button', { name: '查看群体学习进度' }).click();
    await page.getByRole('button', { name: '查看名单' }).first().click();
    const list = page.getByRole('region', { name: '应学名单' });
    await list.getByRole('button', { name: '刷新发布统计' }).click();
    await expect(list.getByRole('link', { name: /查看详情/ })).toHaveCount(20);
    expect(stats).toBe(3);
    expect(reads.filter((x) => x.startsWith('students'))).toEqual(['students0', 'students16']);
});

test('G05 U03 键盘进入只露出一部分的行尾操作，详情返回后焦点与目标可见', async ({ page }) => {
    await prepare(page);
    await page.route('**' + api + 'students/m0', (route) => route.fulfill({ json: profileFor('m0') }));
    await page.setViewportSize({ width: 780, height: 780 });
    await page.goto(path);
    const roster = page.locator('.li-roster');
    const agent = page.getByRole('button', { name: '管理员 Agent', exact: true });
    const left = (await agent.boundingBox())!.x;
    const clear = await roster.getByRole('button', { name: '清空筛选' }).boundingBox();
    expect(left - clear!.x - clear!.width).toBeGreaterThanOrEqual(11.99);
    await page.getByRole('button', { name: '查看群体学习进度' }).click();
    await page.getByRole('button', { name: '查看名单' }).first().click();
    const table = page.getByRole('region', { name: '应学名单滚动区' });
    const link = table.getByRole('link').first();
    await expect(link).toBeVisible();
    const visible = async () =>
        link.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const host = el.closest('[role=region]')!.getBoundingClientRect();
            const overlay = document.querySelector('[aria-label="管理员 Agent"]')!.getBoundingClientRect();
            return (
                r.left >= host.left &&
                r.right <= host.right &&
                overlay.left - r.right >= 11.99 &&
                el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
            );
        });
    await table.locator('thead button').last().focus();
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect.poll(visible).toBe(true);
    await page.keyboard.press('Enter');
    await page.getByRole('link', { name: '返回群体学习进度' }).click();
    await expect(link).toBeFocused();
    await expect.poll(visible).toBe(true);
});

test('实机02/04 人数冲突时仅查看核对组，全部路线中的其他版本仍可勾选', async ({ page }) => {
    await prepare(page);
    const person = { account_id: 'other', username: student.account, name: '其他路线', percent: 100 };
    const confirmed = { expected: 1, learning: 0, completed: 1, completion_percent: 100 };
    const release = { ...courses[0], ...confirmed, route_id: 'r2', route_name: '方向二' };
    await page.route('**' + api + 'released-course-stats*', (r) =>
        r.fulfill({
            json: {
                learning: 1,
                courses: [{ ...courses[0], expected: 20, learning: 20, completed: 0, completion_percent: 0 }, release],
            },
        }),
    );
    await page.route('**' + api + 'released-course-audit?*', (r) => {
        const route = new URL(r.request().url()).searchParams.get('route_id');

        if (route !== 'r2') return r.fallback();
        return r.fulfill({
            json: {
                ...confirmed,
                groups: {
                    expected: [person],
                    learning: [],
                    completed: [person],
                    not_started: [],
                    unknown: [],
                    history: [],
                },
            },
        });
    });
    await page.goto(path + '?route=*');
    const roster = page.getByRole('region', { name: '学习情况名单' });

    await expect(roster.getByText(/发布统计与名单人数已变化/)).toContainText('24 人');
    await expect(roster.getByLabel('选择李四')).toBeDisabled();
    await roster.getByPlaceholder('搜索姓名、账号').fill('其他路线');
    await expect(roster.getByLabel('选择其他路线', { exact: true })).toBeEnabled();
    await expect(roster.locator('.li-count-progress')).toContainText('100%');
    await page.getByRole('button', { name: '查看群体学习进度' }).click();
    await page.getByRole('button', { name: '查看名单' }).first().click();
    const list = page.getByRole('region', { name: '应学名单' });

    await expect(list.getByText(/只读核对名单/)).toBeVisible();
    await expect(list.getByRole('button', { name: '全部 24' })).toBeVisible();
    await expect(list.getByRole('link', { name: /查看详情/ })).toHaveCount(20);
    await list.getByRole('button', { name: '核对人数与名单' }).click();
    await expect(page.getByRole('dialog')).toContainText('名单返回 · 24 人');
    await expect(page.getByRole('dialog')).not.toContainText('完成率 =');
});
