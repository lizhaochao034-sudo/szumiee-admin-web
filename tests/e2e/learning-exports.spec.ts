// 验证正式构建不启用评审适配器，复核导出和管理员通过的范围约束。
import { expect, test } from './isolatedTest';
import { sampleFile, sampleLearningActions } from './learning-v17-sample';
import { personalAudience } from '../../src/features/learning-progress/insights/exportScope';
import { learningWorkbook } from '../../src/features/learning-progress/insights/learningWorkbook';
import { passCandidates, passRequest, checkReceipts } from '../../src/features/learning-progress/insights/passModel';
import { profileScope } from '../../src/features/learning-progress/insights/profileModel';
import type { StudentDetail } from '../../src/features/learning-progress/model';

const student: StudentDetail = {
    id: 'q1',
    account: '001234',
    name: '测试学员',
    training: 'active',
    route: '训练路线',
    routeId: 'r1',
    routePublished: true,
    stage: '初阶',
    percent: 45,
    events: [],
    badges: [],
    courses: [
        {
            id: 'course',
            name: '课程一',
            version: 1,
            versionId: 'v1',
            state: 'learning',
            percent: 45,
            total: { done: 5, count: 11 },
            required: { done: 5, count: 11 },
            chapters: [],
        },
    ],
};
const course = {
    route_id: 'r1',
    route_name: '训练路线',
    stage: '初阶',
    course_id: 'course',
    version_id: 'v1',
    name: '课程一',
    expected: 1,
    learning: 1,
    completed: 0,
    completion_percent: 0,
};

test('X01/02/06 拒绝预览过期、错账号、错版本、重复与截断的记录', async () => {
    const audience = personalAudience(student, 'review');
    const data = () => sampleFile(audience);
    const file = learningWorkbook(audience, data());
    expect(file.type).toContain('spreadsheetml');
    expect(Array.from(new Uint8Array(await file.arrayBuffer()).slice(0, 4))).toEqual([80, 75, 3, 4]);
    expect(() => learningWorkbook(audience, { ...data(), scopeKey: 'other' })).toThrow('重新预览');
    expect(() => learningWorkbook(audience, { ...data(), members: [] })).toThrow('重新预览');
    const duplicate = data();
    duplicate.members.push(duplicate.members[0]);
    expect(() => learningWorkbook(audience, duplicate)).toThrow('重新预览');
    const wrong = data();
    wrong.members[0].student = { ...student, id: 'other' };
    expect(() => learningWorkbook(audience, wrong)).toThrow('重新预览');
    const replaced = data();
    replaced.members[0].courses[0].key = 'new';
    expect(() => learningWorkbook(audience, replaced)).toThrow('重新预览');
    const tooLong = data();
    tooLong.members[0].courses[0].evidence = '字'.repeat(32768);
    expect(() => learningWorkbook(audience, tooLong)).toThrow('Excel 上限');
});

test('W02/03/04 权限、身份、固定报名、回执和重试范围', () => {
    const scope = profileScope(student, [course]);
    const action = sampleLearningActions.directPass;
    const valid = passCandidates(student, scope, action);
    expect(valid).toHaveLength(1);
    expect(passCandidates(student, scope)).toHaveLength(0);
    expect(passCandidates({ ...student, training: 'withdrawn' }, scope, action)).toHaveLength(0);
    expect(passCandidates({ ...student, routeId: undefined }, scope, action)).toHaveLength(0);
    expect(passCandidates({ ...student, stage: '中阶' }, scope, action)).toHaveLength(0);
    const complete: StudentDetail = { ...student, courses: [{ ...student.courses[0], state: 'completed' }] };
    expect(passCandidates(complete, profileScope(complete, [course]), action)).toHaveLength(0);
    const request = passRequest(student, 'course', valid, ' ');
    expect(request.courses[0].versionId).toBe('v1');
    expect(request.evidence).toBeUndefined();
    const ok = { key: valid[0].record.key, message: '已确认', success: true };
    expect(checkReceipts(request, [ok])).toBe(true);
    expect(checkReceipts(request, [ok, ok])).toBe(false);
    expect(checkReceipts(request, [{ ...ok, key: 'other' }])).toBe(false);
    expect(checkReceipts(request, [])).toBe(false);
});

test('X03/04/06 W04 正式构建仅预览名单记录，权限未开放不发送通过请求', async ({ page }) => {
    const writes: string[] = [];
    const downloads: string[] = [];
    page.on('download', (file) => downloads.push(file.suggestedFilename()));
    page.on('request', (req) => {
        if (req.method() !== 'GET' && req.url().includes('/api/')) writes.push(req.url());
    });
    await page.route('**/api/auth/me', (route) =>
        route.fulfill({ json: { id: 'review', name: '评审人员', role: 'admin' } }),
    );
    const old = { ...student, id: 'old', name: '退出成员', training: 'withdrawn', account: '00009' };
    const member = { account_id: 'q1', name: student.name, username: student.account, percent: 45 };
    await page.route('**/progress/students?*', (route) =>
        route.fulfill({ json: { items: [student, old], next_offset: null } }),
    );
    await page.route('**/progress/students/q1', (route) => route.fulfill({ json: student }));
    await page.route('**/released-course-stats*', (route) =>
        route.fulfill({ json: { learning: 1, courses: [course] } }),
    );
    await page.route('**/released-course-audit?*', (route) =>
        route.fulfill({
            json: {
                ...course,
                groups: {
                    expected: [member],
                    learning: [member],
                    completed: [],
                    not_started: [],
                    unknown: [],
                    history: [{ ...member, account_id: 'old', username: old.account, name: old.name }],
                },
            },
        }),
    );
    await page.goto('/learning/progress?include=1');
    const dialog = page.getByRole('dialog');
    await page.getByRole('checkbox', { name: '选择测试学员' }).check();
    await page.getByRole('button', { name: '集体导出' }).click();
    await expect(dialog.getByText('2 人', { exact: true })).toBeVisible();
    await dialog.getByRole('checkbox').uncheck();
    await expect(dialog.getByText('1 人', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: '确认导出' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '批量导出' }).click();
    await expect(dialog.getByText('001234')).toBeVisible();
    await expect(dialog.getByText('已核对 1 条课程记录', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/可能缺少未开放课程和其他版本/)).toBeVisible();
    await expect(dialog.getByText('退出成员')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '确认导出' })).toBeDisabled();
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('link', { name: '查看详情 测试学员' }).click();
    await expect(page.getByRole('button', { name: '管理员直接通过' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '老师直接确认' })).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(downloads).toEqual([]);
});
