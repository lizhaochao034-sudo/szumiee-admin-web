// V23 的新增交互与本地草稿边界。只使用隔离响应，禁止把计划字段写入业务接口。
import { expect, test } from './isolatedTest';
import {
    courseImportChanges,
    importCourseChapters,
    preflightCourseExcel,
} from '../../src/features/course-library/courseExcelImport';
import { typicalWidth } from '../../src/features/learning-data/columnWidths';
import { chapterHeading } from '../../src/features/course-library/courseEditorModel';
import type { CourseRef, RouteContent } from '../../src/features/learning-data/types';
import {
    clearPrerequisites,
    prerequisites,
    routeWriteLimit,
} from '../../src/features/learning-data/routeDraftRelations';
import { planArrangement, prerequisiteOptions } from '../../src/features/learning-routes/course-arrangement';
import { planCourseSelection, referenceUpdates } from '../../src/features/learning-routes/courseSelection';
import {
    button,
    courseDetail,
    coursesKey,
    firstRouteKey,
    initialStamp,
    savedStamp,
    publishKey,
    mockLearningApi,
    routesUrl,
    secondRoute,
    secondRouteKey,
    switchRoute,
    routeName,
} from './learningApi';

function courseRef(id: string): CourseRef {
    return { course_id: id, version: 0, prerequisite_id: null };
}

function example(): RouteContent {
    return {
        period: '2026-2027',
        name: '路线',
        description: '',
        stages: [
            { stage_id: 's1', level: '初阶', courses: ['a', 'b', 'c', 'd'].map(courseRef) },
            { stage_id: 's2', level: '中阶', courses: ['e'].map(courseRef) },
        ],
    };
}

test('同阶段多前置只做试排，前移、循环与重复拦截，移除不丢第二项', () => {
    const base = example();
    const fields = { stageId: 's1', order: '3', prerequisiteIds: ['a', 'b'] };
    const options = prerequisiteOptions(base.stages, 'c', fields);
    expect(options.map((x) => x.course_id)).toEqual(['a', 'b']);
    const result = planArrangement(base, 'c', fields);
    if ('error' in result) throw new Error(result.error);
    const draft = result.transform(base);
    expect(routeWriteLimit(draft)).toContain('试排');
    for (const ids of [['a', 'a'], ['c'], ['d'], ['e'], ['absent']]) {
        expect(planArrangement(base, 'c', { ...fields, prerequisiteIds: ids })).toEqual({ error: 'prerequisite' });
    }
    expect(planArrangement(draft, 'c', { ...fields, order: '1' })).toEqual({ error: 'prerequisite' });
    expect(planArrangement(draft, 'a', { ...fields, order: '4', prerequisiteIds: [] })).toEqual({
        error: 'dependents',
        ids: ['c'],
    });
    const left = clearPrerequisites(draft.stages, new Set(['a']));
    expect(prerequisites(left[0].courses[2])).toEqual(['b']);
    expect(prerequisites(draft.stages[0].courses[2])).toEqual(['a', 'b']);
    expect(routeWriteLimit(base)).toBe('');
});

test('复制按前置顺序试排，缺项明确列出，不提交副本和源标识', () => {
    const source = { origin: '其他路线', related: [], incomplete: false, dependencies: ['a', 'b'] };
    const sources = new Map([
        ['c', source],
        ['b', { ...source, dependencies: [] }],
    ]);
    const plan = planCourseSelection(['c', 'b'], sources, false);
    expect(plan.refs.map((row) => row.course_id)).toEqual(['b', 'c']);
    expect(plan.missing).toEqual(['a']);
    const value = example();
    value.stages[0].courses = plan.refs;
    expect(routeWriteLimit(value)).toContain('独立课程副本');
    expect(planCourseSelection(['c', 'b'], sources, true).refs).toEqual(['c', 'b'].map(courseRef));
});

test('单课导入识别新旧标记，保留旧项和独立统计字段，超限与去标后重名阻断', () => {
    const row = {
        rowNumber: 2,
        stage: '初阶',
        course: '电路',
        chapterNo: '1',
        chapterName: '入门',
        tasks: ['【选做】练习', '[必做]试验', '[选修]走线', '【必修】测量', '阅读'],
    };
    const initial = importCourseChapters([], [row], 'append');
    const old = initial[0].tasks[0];
    expect(initial[0].tasks.map((t) => [t.requirement, t.estimated_minutes])).toEqual([
        ['optional', 30],
        ['required', 30],
        ['optional', 30],
        ['required', 30],
        ['required', 30],
    ]);
    Object.assign(old, { task_id: 'saved', description: '保留', counts_toward_progress: false, estimated_minutes: 78 });
    const replace = (name: string) => importCourseChapters(initial, [{ ...row, tasks: [name] }], 'replace')[0].tasks[0];
    expect(replace('练习')).toEqual(old);
    expect(replace('【必做】练习')).toEqual({ ...old, requirement: 'required' });
    expect(replace('其他').task_id).toBeUndefined();
    const mixed = [{ ...row, tasks: ['【必做】练习', '试验', '阅读'] }];
    expect(courseImportChanges(initial, mixed, 'replace')).toEqual({ added: 1, kept: 1, changed: 1, removed: 3 });
    expect(courseImportChanges(initial, mixed, 'append')).toEqual({ added: 3, kept: 0, changed: 0, removed: 0 });
    expect(importCourseChapters(initial, mixed, 'replace')[0].tasks[2].clientKey).not.toBe(
        initial[0].tasks[4].clientKey,
    );
    expect(importCourseChapters(initial, mixed, 'append')[0]).toEqual(initial[0]);

    expect(preflightCourseExcel([{ ...row, tasks: ['【选做】', '阅读', '[必修]阅读'] }]).errors).toHaveLength(2);
    const tasks = Array.from({ length: 10 }, (_, i) => String(i));
    const hundred = Array.from({ length: 100 }, (_, i) => ({ ...row, chapterNo: String(i + 1), tasks }));
    expect(preflightCourseExcel(hundred).errors).toEqual([]);
    expect(preflightCourseExcel([...hundred, { ...row, chapterNo: '101' }]).errors).toHaveLength(2);
});

test('课程试排应用后仍可修改，保存受限时保留输入且不提交路线', async ({ page }) => {
    const items = ['电路设计', 'C语言', '51单片机'].map((name, i) => ({ ...courseDetail, name, course_id: 'q' + i }));
    const api = await mockLearningApi(page, {
        [coursesKey]: (r) => r.fulfill({ json: { items, next_offset: null } }),
        [firstRouteKey]: (r) =>
            r.fulfill({
                json: {
                    ...secondRoute,
                    route_id: 'route-1',
                    stages: [{ stage_id: 's1', level: '初阶', courses: items.map((c) => courseRef(c.course_id)) }],
                },
            }),
        ...Object.fromEntries(
            items
                .flatMap((item) => [
                    [coursesKey + '/' + item.course_id, item],
                    [coursesKey + '/' + item.course_id + '/assignments', { items: [], can_write: false }],
                ])
                .map(([key, json]) => [key, (r: import('@playwright/test').Route) => r.fulfill({ json })]),
        ),
    });
    await page.goto(routesUrl);
    await button(page, '编辑路线').click();
    await page
        .getByRole('button', { name: /51单片机/ })
        .first()
        .click();
    const select = page.locator('.lr-arrangement-controls .ant-select').last();
    await select.click();
    for (const name of ['电路设计', 'C语言']) {
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: name }).click();
    }
    await page.keyboard.press('Escape');
    await button(page, '应用').click();
    await expect(select).toContainText('+1');
    await button(page, '保存草稿').click();
    await expect(page.getByText(/当前接口无法完整保存并回读/)).toBeVisible();
    await expect(select).toContainText('+1');
    await page.getByLabel('课程顺序').fill('1');
    await button(page, '应用').click();
    await expect(page.getByText(/前置课程必须属于同一阶段/)).toBeVisible();
    expect(api.writes).toEqual([]);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('批量停用只重试失败项，跳过不可执行项，按课程最新版本回传', async ({ page }) => {
    const first = 'PATCH /api/auth/learning/courses/course-1/availability';
    const failed = 'PATCH /api/auth/learning/courses/course-3/availability';
    const items = [
        courseDetail,
        { ...courseDetail, name: '已关闭', course_id: 'course-2', status: 'disabled' },
        { ...courseDetail, name: '需重试', course_id: 'course-3' },
    ].map((item) => ({ ...item }));
    let attempt = 0;
    let allow = true;
    const api = await mockLearningApi(page, {
        'GET /api/auth/learning/capabilities': (r) => r.fulfill({ json: { can_manage_course_availability: allow } }),
        [coursesKey]: (r) => r.fulfill({ json: { items, next_offset: null } }),
        [coursesKey + '/course-2']: (r) => r.fulfill({ json: items[1] }),
        [coursesKey + '/course-3']: (r) => r.fulfill({ json: items[2] }),
        [first]: (r) => r.fulfill({ json: Object.assign(items[0], { status: 'disabled', updated_at: savedStamp }) }),
        [failed]: (r) => {
            if (!attempt++) {
                items[2].updated_at = savedStamp;
                return r.fulfill({ status: 409, json: { detail: '课程版本有变化' } });
            }
            return r.fulfill({
                json: Object.assign(items[2], { status: 'disabled', updated_at: '2026-01-03T00:00:00Z' }),
            });
        },
    });
    await page.goto(routesUrl + '?view=courses');
    const select = page.getByLabel('全选本页课程');
    await select.check();
    const action = button(page, '批量停用');
    await action.click();
    const dialog = page.getByRole('dialog', { name: /确认停用/ });
    await expect(dialog).toContainText('确认停用 2 门课程');
    await expect(dialog).toContainText('跳过 1 门');
    await dialog.getByRole('button', { name: '取消' }).click();
    expect(api.writes).toHaveLength(0);
    await action.click();
    await dialog.getByRole('button', { name: '停用', exact: true }).click();
    await expect(page.getByText(/已停用 1 门课程，跳过 1 门，失败 1 门/)).toBeVisible();
    await expect(page.getByLabel('选择需重试')).toBeChecked();
    await expect(page.getByLabel('选择已关闭')).not.toBeChecked();
    await expect(page.getByLabel('选择回归课程')).not.toBeChecked();
    await action.click();
    await expect(dialog).toContainText('确认停用 1 门课程');
    await dialog.getByRole('button', { name: '停用', exact: true }).click();
    await expect(page.locator('.cl-card tbody tr').getByText('已停用', { exact: true })).toHaveCount(3);
    expect(api.writes).toEqual([
        { key: first, payload: { disabled: true, expected_updated_at: initialStamp } },
        { key: failed, payload: { disabled: true, expected_updated_at: initialStamp } },
        { key: failed, payload: { disabled: true, expected_updated_at: savedStamp } },
    ]);
    allow = false;
    await page.reload();
    await expect(select).toBeDisabled();
    await expect(button(page, '启用')).toHaveCount(0);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('章节与任务分别拖动和键盘排序，勾选错误跟随原记录，取消与放弃不写入', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.goto(routesUrl + '?view=courses&course=course-1');
    await button(page, '编辑课程').click();
    const tasks = page.getByRole('table', { name: '第 1 章任务' });
    for (let i = 1; i <= 3; i++) {
        await button(page, '添加任务').first().click();
        await page.getByLabel('第 1 章 第 ' + i + ' 项任务名称').fill('练习' + i);
        await page.getByLabel('第 1 章 第 ' + i + ' 项预计完成时长').fill(i === 1 ? '1441' : '30');
    }
    const rows = tasks.locator('tbody tr');
    await rows.first().getByRole('checkbox').check();
    const keys = async () => rows.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-sort-key')));
    const [a, b, c] = await keys();
    await rows.first().getByRole('button').press('ArrowDown');
    expect(await keys()).toEqual([b, a, c]);
    await expect(rows.nth(1).getByRole('button')).toBeFocused();
    await expect(rows.nth(1).getByRole('checkbox')).toBeChecked();
    await expect(rows.nth(1).getByRole('alert')).toContainText('1–1440');
    await rows.nth(1).getByRole('button').dragTo(rows.last().getByRole('button'));
    expect(await keys()).toEqual([b, c, a]);
    await expect(rows.last().getByRole('checkbox')).toBeChecked();
    await expect(page.getByLabel('第 1 章 第 3 项任务名称')).toHaveValue('练习1');
    await expect(rows.last().getByRole('alert')).toHaveCount(1);
    await rows.nth(1).getByRole('checkbox').check();
    await button(page, '删除任务').first().click();
    await button(page, '确认删除').click();
    await expect(rows).toHaveCount(1);
    expect(await keys()).toEqual([b]);
    await expect(rows.getByRole('alert')).toHaveCount(0);
    await expect(page.getByLabel('第 1 章 第 1 项任务名称')).toHaveValue('练习2');
    await button(page, '管理章节').click();
    const modal = page.getByRole('dialog', { name: '管理章节' });
    const chapters = modal.locator('tbody tr');
    await chapters.first().getByRole('checkbox').check();
    await chapters.first().getByRole('textbox').fill('');
    await chapters.first().getByRole('button').dragTo(chapters.last().getByRole('button'));
    await expect(chapters.last()).toHaveAttribute('data-sort-key', 'chapter-1');
    await expect(chapters.last().getByRole('checkbox')).toBeChecked();
    await expect(chapters.last().getByRole('alert')).toBeVisible();
    await modal.getByRole('button', { name: '取消' }).click();
    await button(page, '放弃修改').click();
    await expect(modal).toBeHidden();
    await button(page, '管理章节').click();
    await expect(chapters.first().getByRole('textbox')).toHaveValue('回归章节一');
    await chapters.first().getByRole('button').press('ArrowDown');
    await expect(chapters.last().getByRole('button')).toBeFocused();
    await button(page, '应用修改').click();
    await expect(modal).toBeHidden();
    await expect(page.locator('[data-open-chapter]').first()).toHaveAttribute('data-open-chapter', 'chapter-2');
    await button(page, '退出').click();
    await button(page, '放弃修改').click();
    await expect(page.locator('[data-open-chapter]').first()).toHaveAttribute('data-open-chapter', 'chapter-1');
    await button(page, '编辑课程').click();
    await expect(rows).toHaveCount(1);
    await expect(tasks).toContainText('本章暂无任务');
    expect(api.writes).toEqual([]);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('发布响应丢失时先核对名单，不重发，不假定失败或成功', async ({ page }) => {
    let published = false;
    let finish = () => {};
    const blocked = new Promise<void>((resolve) => {
        finish = resolve;
    });
    const key = firstRouteKey + '/recipients';
    const api = await mockLearningApi(page, {
        [key]: async (r) => {
            if (published) await blocked;
            return r.fulfill({
                json: {
                    students: [],
                    revision: 'members',
                    published_at: published ? savedStamp : null,
                    published_updated_at: published ? initialStamp : null,
                    next_offset: null,
                },
            });
        },
        [publishKey]: (r) => {
            published = true;
            return r.abort('failed');
        },
    });
    await page.goto(routesUrl);
    await button(page, '发布').click();
    await button(page, '确认发布').click();
    try {
        await expect(page.getByText(/无法确认操作结果/)).toBeVisible();
        await expect.poll(() => api.requests.filter((k) => k === key).length).toBeGreaterThanOrEqual(2);
        await expect(button(page, '发布')).toBeDisabled();
        await expect(page.getByText('学习路线已发布。')).toHaveCount(0);
    } finally {
        finish();
    }
    await expect(button(page, '重新发布')).toBeEnabled();
    await expect(page.getByText('已重新核对，本版已发布，请勿重复提交。')).toBeVisible();
    expect(api.writes).toHaveLength(1);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('汇报要求未知时只在当前草稿试填，撤销不影响其余字段', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.goto(routesUrl + '?view=courses&course=course-1');
    await button(page, '编辑课程').click();
    const name = page.getByLabel('课程名称', { exact: true });
    const control = page.getByRole('combobox', { name: '汇报要求' });
    await name.fill('课名不会被撤销');
    await expect(button(page, '保存课程')).toBeEnabled();
    for (const choice of ['需要汇报', '无需汇报']) {
        await control.click();
        await page.getByRole('option', { name: choice, exact: true }).click();
        await expect(button(page, '保存课程')).toBeDisabled();
        await expect(page.getByText('汇报要求“' + choice + '”', { exact: false })).toBeVisible();
    }
    await button(page, '撤销试填').click();
    await expect(page.getByText('未提供原值，仅供试填')).toBeVisible();
    await expect(name).toHaveValue('课名不会被撤销');
    await expect(button(page, '保存课程')).toBeEnabled();
    await name.fill(courseDetail.name);
    await expect(button(page, '保存课程')).toBeDisabled();
    expect(api.writes).toEqual([]);
    expect(api.pageErrors).toEqual([]);
    expect(api.unexpected).toEqual([]);
});

test('实机03 未定义状态不显示已启用，也不能从全选或单行执行启停', async ({ page }) => {
    const unknown = {
        ...courseDetail,
        course_id: 'course-2',
        name: '测试目录课程',
        status: '测试',
        latest_version_number: null,
    };
    await mockLearningApi(page, {
        'GET /api/auth/learning/capabilities': (r) => r.fulfill({ json: { can_manage_course_availability: true } }),
        [coursesKey]: (r) => r.fulfill({ json: { items: [courseDetail, unknown], next_offset: null } }),
        [coursesKey + '/course-2']: (r) => r.fulfill({ json: unknown }),
    });

    await page.goto(routesUrl + '?view=courses');
    const row = page.getByRole('row').filter({ hasText: unknown.name });
    await expect(row.getByText('测试', { exact: true })).toBeVisible();
    await expect(row.getByRole('button', { name: '停用' })).toHaveCount(0);
    await expect(row.getByRole('checkbox')).toBeDisabled();
    await page.getByLabel('全选本页课程').check();
    await expect(row.getByRole('checkbox')).not.toBeChecked();
    await expect(page.locator('.cl-search')).toContainText('已选 1 门');
    await button(page, '批量停用').click();
    await expect(page.getByRole('dialog')).toContainText('确认停用 1 门课程');
    await expect(page.getByRole('dialog')).not.toContainText(unknown.name);
});

test('实机06 沿用课程在课名下列出全部来源，不能将读取失败当作未关联', async ({ page }) => {
    let fail = false;
    const extra = { ...courseDetail, course_id: 'orphan', name: '基础课程' };
    const api = await mockLearningApi(
        page,
        {
            [coursesKey]: (r) => r.fulfill({ json: { items: [courseDetail, extra], next_offset: null } }),
            [coursesKey + '/orphan']: (r) => r.fulfill({ json: extra }),
            ['GET /api/auth/learning/routes/route-2']: (r) =>
                fail
                    ? r.fulfill({ status: 503, json: { detail: '不可用' } })
                    : r.fulfill({
                          json: {
                              ...secondRoute,
                              stages: [
                                  {
                                      ...secondRoute.stages[0],
                                      courses: [{ course_id: courseDetail.course_id, prerequisite_id: null }],
                                  },
                              ],
                          },
                      }),
        },
        true,
    );
    await page.goto(routesUrl + '?view=courses&create=course');
    await button(page, '沿用已有课程').click();
    const picker = page.locator('.ce-reuse');
    await expect(picker.locator('.cl-source')).toHaveText([
        '回归学习路线、回归进阶路线（多路线引用，归属待核）',
        '未关联路线',
    ]);
    await expect(picker.locator('.admin-short-tag').first()).toHaveCSS('width', '80px');
    await expect(picker.locator('.admin-short-tag').first()).toHaveCSS('height', '24px');
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    fail = true;
    await button(page, '沿用已有课程').click();
    await expect(picker.locator('.cl-source').first()).toHaveText('路线引用读取失败');
    await expect(picker.getByText('未关联路线')).toHaveCount(0);
    fail = false;
    await button(page, '重试路线引用').click();
    await expect(picker.locator('.cl-source').last()).toHaveText('未关联路线');
    expect(api.writes).toHaveLength(0);
});

test('实机07 已有章节编号只在含序号的标题处去重，编辑名称和正文不被改写', async ({ page }) => {
    expect(chapterHeading('第一章　设备调试入门')).toBe('设备调试入门');
    expect(chapterHeading('第 １２ 章：操作')).toBe('操作');
    expect(chapterHeading('复习第一章')).toBe('复习第一章');
    expect(chapterHeading('第1章程修订')).toBe('第1章程修订');
    const name = '第 1 章 回归章节一';
    const detail = { ...courseDetail, chapters: [{ ...courseDetail.chapters[0], name }, courseDetail.chapters[1]] };
    const api = await mockLearningApi(page, { [coursesKey + '/course-1']: (r) => r.fulfill({ json: detail }) });
    await page.goto(routesUrl + '?view=courses');
    await button(page, courseDetail.name).click();
    await expect(page.locator('.ce-chapters strong').first()).toHaveText('回归章节一');
    await page.locator('.ce-chapters button').first().click();
    await expect(page.locator('.ce-chapter h2')).toHaveText(/^第 1 章\s*回归章节一$/);
    await button(page, '编辑章节').click();
    await expect(page.getByLabel('章节名称', { exact: true })).toHaveValue(name);
    expect(api.writes).toHaveLength(0);
});

test('实机08/09 列宽按常用字长分配，缺值、混排与单个极长值不挤压其他列', () => {
    expect(typicalWidth(['', '甲乙', 'ABC', '课程'.repeat(40)], 14, 10, 100)).toBe(28);
    expect(typicalWidth(['第1章', '第五章'], 14, 10, 100)).toBe(39);
    expect(typicalWidth(['1'.repeat(14)], 11, 64, 110)).toBe(88);
    expect(typicalWidth([], 14, 72, 190)).toBe(72);
    expect(typicalWidth(['课'.repeat(40)], 14, 72, 190)).toBe(190);
});

test('实机10 选课五列合并来源，已在路线的课程禁选，外部课程保留试排和共享说明', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    const external = { ...courseDetail, course_id: 'foreign', name: '同名外部课程' };
    const extra = Array.from({ length: 10 }, (_, index) => ({
        ...courseDetail,
        course_id: 'local-' + index,
        name: '补充课程' + index,
    }));
    const api = await mockLearningApi(
        page,
        {
            [coursesKey]: (r) => r.fulfill({ json: { items: [courseDetail, ...extra, external], next_offset: null } }),
            ...Object.fromEntries(
                extra.map((item) => [
                    coursesKey + '/' + item.course_id,
                    (r: import('@playwright/test').Route) => r.fulfill({ json: item }),
                ]),
            ),
            [coursesKey + '/foreign']: (r) => r.fulfill({ json: external }),
            [secondRouteKey]: (r) =>
                r.fulfill({
                    json: {
                        ...secondRoute,
                        stages: [
                            {
                                ...secondRoute.stages[0],
                                courses: [{ course_id: external.course_id, prerequisite_id: null }],
                            },
                        ],
                    },
                }),
        },
        true,
    );
    await page.goto(routesUrl);
    await button(page, '编辑路线').click();
    await button(page, '添加已有课程').click();
    const picker = page.getByRole('table', { name: '课程选择列表' });
    await expect(picker.getByRole('columnheader')).toHaveText(['课程名称', '等级', '章节', '任务', '添加方式']);
    const rows = picker.locator('tbody tr');
    await expect(rows.first().getByRole('checkbox')).toBeDisabled();
    const source = rows.last();
    await expect(source.locator('td:first-child .cl-source')).toHaveText(secondRoute.name);
    await expect(source.locator('td:last-child')).toHaveText('复制添加');
    await source.getByRole('checkbox').check();
    await expect(button(page, '添加至试排')).toBeEnabled();
    await expect(source.getByRole('checkbox')).toBeFocused();
    await expect(source).toBeInViewport({ ratio: 0.99 });
    await expect(button(page, '添加至试排')).toBeInViewport({ ratio: 0.99 });
    await page.getByRole('checkbox', { name: /沿用原共享引用/ }).check();
    await expect(source.locator('td:last-child')).toHaveText('共享添加');
    await expect(button(page, '添加所选课程')).toBeEnabled();
    expect(api.writes).toHaveLength(0);
});

test('实机11/12 切换路线后选择框恢复占位，复用说明与勾选同排且创建仍受保护', async ({ page }) => {
    const api = await mockLearningApi(page, {}, true);
    await page.goto(routesUrl);
    await switchRoute(page, secondRoute.name);
    const select = page.locator('.lr-route-choice');
    await expect(select).toContainText('路线选择');
    await expect(select).not.toContainText(secondRoute.name);
    await switchRoute(page, routeName);
    await expect(select).toContainText('路线选择');
    await button(page, '添加路线').click();
    const modal = page.getByRole('dialog', { name: '新增学习路线' });
    await modal.locator('.ant-select').click();
    await page
        .locator('.ant-select-dropdown:visible .ant-select-item-option')
        .filter({ hasText: routeName })
        .first()
        .click();
    const ack = modal.getByRole('checkbox', { name: /仅沿用已有课程引用/ });
    await expect(ack).toBeVisible();
    const offset = await modal.locator('.lr-copy-note .ant-checkbox-wrapper').evaluate((label) => {
        const [box, description] = Array.from(label.children).map((n) => n.getBoundingClientRect());
        return Math.abs(box.y + box.height / 2 - description.y - description.height / 2);
    });
    expect(offset).toBeLessThanOrEqual(1);
    await expect(button(page, '创建路线')).toBeDisabled();
    await ack.check();
    await expect(button(page, '创建路线')).toBeEnabled();
    await ack.uncheck();
    await expect(button(page, '创建路线')).toBeDisabled();
    expect(api.writes).toHaveLength(0);
});

test('实机13 仅章内空资料去掉外框，课级资料沿用原有样式', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.goto(routesUrl);
    await expect(page.locator('.lr-detail .course-resources').first()).toHaveCSS('border-top-width', '1px');
    await page
        .getByRole('button', { name: /回归章节一/ })
        .first()
        .click();
    const resource = page.locator('.lr-inline-chapter .course-resources');
    await expect(resource).toContainText('暂无参考资料');
    await expect(resource).toHaveCSS('padding-left', '0px');
    await expect(resource).toHaveCSS('border-top-width', '0px');
    const height = await resource.evaluate((el) => el.getBoundingClientRect().height);
    expect(Math.abs(height - 54.5)).toBeLessThanOrEqual(1);
    expect(api.writes).toHaveLength(0);
});

test('实机14 导入模板、标记说明和文件选择按阅读顺序排列', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.goto(routesUrl + '?view=courses&create=course');
    await button(page, 'Excel 单课导入').click();
    const hint = page.locator('.ce-import-dialog .ce-import-hint');
    await expect(hint).toContainText('【必修】【选修】');
    await expect(hint).toContainText('默认必做、30 分钟');
    expect(
        await hint.evaluate((n) => [
            n.previousElementSibling?.textContent?.includes('单课章节模板'),
            n.nextElementSibling?.classList.contains('ce-drop'),
        ]),
    ).toEqual([true, true]);
    expect(api.writes).toHaveLength(0);
});

test('实机15 版本提示区分缺值与升级。保存、发布保护不变，切换路线清空旧提示', async ({ page }) => {
    const upgraded = { ...courseDetail, latest_version_number: 2 };
    const api = await mockLearningApi(
        page,
        {
            [coursesKey]: (r) => r.fulfill({ json: { items: [upgraded], next_offset: null } }),
            [firstRouteKey]: (r) =>
                r.fulfill({
                    json: {
                        ...secondRoute,
                        route_id: 'route-1',
                        name: routeName,
                        stages: [
                            {
                                stage_id: 's1',
                                level: '初阶',
                                courses: [
                                    {
                                        course_id: upgraded.course_id,
                                        course_version_id: 'ver1',
                                        course_version_number: 1,
                                        name: upgraded.name,
                                        prerequisite_id: null,
                                    },
                                ],
                            },
                        ],
                    },
                }),
        },
        true,
    );
    await page.goto(routesUrl);
    const note = page.locator('.lr-version-note');
    await expect(note).toContainText('「回归课程」路线引用 v1，课程库可用 v2');
    await expect(button(page, '发布')).toBeDisabled();
    await expect(button(page, '发布')).toHaveAccessibleDescription(/课程库可用 v2/);
    await switchRoute(page, secondRoute.name);
    await expect(note).toHaveCount(0);
    await button(page, '编辑路线').click();
    await expect(button(page, '保存草稿')).toBeDisabled();
    expect(api.writes).toHaveLength(0);
});

test('实机15 版本相同、停用和缺少可用版本时不虚报升级，缺引用只写待核对', () => {
    const route = example();
    const record = {
        course_id: 'a',
        versions: [],
        draft: null,
        databaseContent: { name: '实验课', description: '', chapters: [] },
        databaseStatus: 'active',
        availableNumber: 3,
    };
    expect(referenceUpdates(route, [record])).toEqual(['「实验课」路线引用版本待核对，课程库可用 v3']);
    route.stages[0].courses[0].sharedVersionNumber = 3;
    expect(referenceUpdates(route, [record])).toEqual([]);
    expect(referenceUpdates(route, [{ ...record, availableNumber: 4, databaseStatus: 'disabled' }])).toEqual([]);
    expect(referenceUpdates(route, [{ ...record, availableNumber: null }])).toEqual([]);
    expect(referenceUpdates(route, [{ ...record, availableNumber: 4 }])).toEqual([
        '「实验课」路线引用 v3，课程库可用 v4',
    ]);
});
