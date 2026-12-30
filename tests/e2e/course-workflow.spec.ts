// 用真实形状的接口回执检查 V23 的单次保存、路线采用、名单和独立发布边界。
import { expect, test, type Page } from './isolatedTest';
import {
    button,
    mockLearningApi,
    addChapter,
    course,
    courseDetail,
    courseName,
    detailKey,
    coursesKey,
    draftKey,
    publishKey,
    firstRouteKey,
    secondRoute,
    secondRouteKey,
    routesUrl,
    initialStamp,
    savedStamp,
    routeName,
    rosterRevision,
} from './learningApi';
const list = routesUrl + '?view=courses';
const url = list + '&course=course-1';
const saveDraft = 'PUT /api/auth/learning/courses/course-1/draft';
const makeAvailable = 'POST /api/auth/learning/courses/course-1/versions';
const latest = '00000000-0000-4000-8000-000000000002';
const original = '00000000-0000-4000-8000-000000000001';
function pinned() {
    return {
        ...secondRoute,
        route_id: 'route-1',
        name: routeName,
        stages: [
            {
                stage_id: 'stage-1',
                level: '初阶',
                courses: [
                    {
                        course_id: course.course_id,
                        course_version_id: original,
                        course_version_number: 1,
                        prerequisite_id: null,
                        name: courseName,
                        pos: 1,
                    },
                ],
            },
        ],
    };
}
function release(routeId: string, name: string) {
    return {
        route_id: routeId,
        published_at: initialStamp,
        published_updated_at: initialStamp,
        snapshot: {
            name,
            description: '',
            stages: [
                {
                    name: '初阶',
                    courses: [{ course_id: course.course_id, name: courseName, course_version_id: original }],
                },
            ],
        },
    };
}
async function noExtra(page: Page) {
    await expect(page.locator('main')).not.toContainText(
        /选择版本|查看版本|发布版本|复制课程|计入进度|更多操作|草稿预览|重新选择版本/,
    );
    await expect(page.getByRole('button', { name: /预览|更换版本|发布课程|复制课程|采用此版本/ })).toHaveCount(0);
}
test('课程详情的任务组初始收起，进入独立章节后展开本章任务，返回保持收起', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.goto(url);
    const groups = page.locator('.ce-task-section details');
    await expect(groups).toHaveCount(2);
    await expect(page.locator('.ce-task-section details[open]')).toHaveCount(0);
    await page.locator('[data-open-chapter]').first().click();
    const details = page.locator('section[aria-label="本章任务"] details');
    await expect(details).toHaveJSProperty('open', true);
    await details.locator('summary').click();
    await expect(details).toHaveJSProperty('open', false);
    await button(page, '返回课程').click();
    await expect(groups).toHaveCount(2);
    await expect(page.locator('.ce-task-section details[open]')).toHaveCount(0);
    expect(api.writes).toEqual([]);
});
test('课程等级首尾定位后用空格确认，Tab 与反向 Tab 只移动焦点', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.goto(url);
    await button(page, '编辑课程').click();
    const level = page.getByRole('combobox', { name: '课程等级' });
    const select = page.locator('.ce-basic .ant-select').filter({ has: level });
    const current = page.locator('.ant-select-dropdown:visible .ant-select-item-option-active');
    await select.click();
    await expect(current).toContainText('初阶');
    await level.press('End');
    await expect(current).toContainText('高阶');
    await level.press('Home');
    await expect(current).toContainText('初阶');
    await level.press('ArrowDown');
    await expect(current).toContainText('中阶');
    await level.press('Space');
    await expect(select).toHaveText('中阶');
    await expect(level).toHaveAttribute('aria-expanded', 'false');
    await expect(level).toBeFocused();
    await level.press('ArrowDown');
    await expect(level).toHaveAttribute('aria-expanded', 'true');
    await level.press('End');
    await expect(current).toContainText('高阶');
    await level.press('Tab');
    await expect(page.getByLabel('课程简介')).toBeFocused();
    await expect(level).toHaveAttribute('aria-expanded', 'false');
    await expect(select).toHaveText('中阶');
    await page.keyboard.press('Shift+Tab');
    await expect(level).toBeFocused();
    await level.press('ArrowDown');
    await expect(level).toHaveAttribute('aria-expanded', 'true');
    await level.press('Home');
    await expect(current).toContainText('初阶');
    await level.press('Shift+Tab');
    await expect(page.getByLabel('课程名称', { exact: true })).toBeFocused();
    await expect(select).toHaveText('中阶');
    expect(api.writes).toEqual([]);
});

test('收起基本信息和任务后按页面顺序定位错误，修正一项保留其他提示', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.goto(url);
    await button(page, '编辑课程').click();
    const name = page.getByLabel('课程名称', { exact: true });
    const task = page.getByLabel('第 1 章 第 1 项任务名称');
    const minutes = page.getByLabel('第 1 章 第 1 项预计完成时长');
    await name.fill('');
    await button(page, '添加任务').first().click();
    await minutes.fill('1441');
    await page.locator('.ce-basic summary').click();
    await button(page, '全部收起').click();
    await button(page, '保存课程').click();
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription('请填写课程名称');
    await expect(page.locator('.ce-feedback')).toHaveText('请填写课程名称');
    await name.fill('校验顺序');
    await button(page, '保存课程').click();
    await expect(task).toBeFocused();
    await expect(task).toHaveAccessibleDescription('请填写任务名称');
    await task.fill('保留分钟错误');
    await expect(minutes).toHaveAccessibleDescription('请填写 1–1440 的正整数');
    await button(page, '保存课程').click();
    await expect(minutes).toBeFocused();
    await minutes.fill('60');
    await expect(minutes).toHaveAttribute('aria-invalid', 'false');
    await expect(minutes).not.toHaveAttribute('aria-describedby', /.+/);
    await expect(page.locator('.ce-feedback')).toHaveCount(0);
    expect(api.writes).toEqual([]);
});

test('已有路线从三章改四章，课程可用、路线草稿与发布快照各自生效', async ({ page }) => {
    let item = {
        ...courseDetail,
        chapter_count: 3,
        chapters: [...courseDetail.chapters, { chapter_id: 'chapter-3', name: '练习', no: '3', tasks: [] }],
    };
    let active = false;
    let adopted = original;
    let released = original;
    function checkpoint() {
        const count = (id: string) => (id === original ? 3 : item.chapters.length);
        return [active ? item.chapters.length : 3, count(adopted), count(released)];
    }
    const api = await mockLearningApi(page, {
        [coursesKey]: (r) =>
            r.fulfill({
                json: {
                    items: [{ ...course, chapter_count: item.chapter_count, latest_version_number: active ? 2 : 1 }],
                    next_offset: null,
                },
            }),
        [detailKey]: (r) => r.fulfill({ json: item }),
        [firstRouteKey]: (r) => r.fulfill({ json: pinned() }),
        [firstRouteKey + '/recipients']: (r) =>
            r.fulfill({
                json: {
                    revision: rosterRevision,
                    students: [],
                    published_at: initialStamp,
                    published_updated_at: initialStamp,
                },
            }),
        [firstRouteKey + '/release']: (r) => r.fulfill({ json: release('route-1', routeName) }),
        [saveDraft]: (r) => {
            const body = r.request().postDataJSON();
            expect(body.expected_revision).toBe(courseDetail.draft_revision);
            item = {
                ...item,
                ...body,
                chapter_count: 4,
                chapters: body.chapters.map((ch: { chapter_id?: string }, i: number) => ({
                    ...ch,
                    chapter_id: ch.chapter_id ?? 'new4',
                    no: String(i + 1),
                })),
                draft_revision: 'b'.repeat(64),
            };
            return r.fulfill({ json: item });
        },
        [makeAvailable]: (r) => {
            expect(r.request().postDataJSON().expected_revision).toBe(item.draft_revision);
            active = true;
            return r.fulfill({
                status: 201,
                json: {
                    course_id: course.course_id,
                    version_id: latest,
                    version_number: 2,
                    draft_revision: item.draft_revision,
                    status: 'published',
                },
            });
        },
        [detailKey + '/versions']: (r) =>
            r.fulfill({
                json: {
                    items: [
                        {
                            course_id: course.course_id,
                            version_id: latest,
                            version_number: 2,
                            draft_revision: item.draft_revision,
                            status: 'published',
                        },
                    ],
                    next_offset: null,
                },
            }),
        [publishKey]: (r) => {
            expect(r.request().postDataJSON()).toEqual({
                expected_updated_at: savedStamp,
                expected_revision: rosterRevision,
            });
            released = adopted;
            return r.fulfill({
                json: {
                    revision: rosterRevision,
                    students: [],
                    published_at: savedStamp,
                    published_updated_at: savedStamp,
                },
            });
        },
        [draftKey]: (r) => {
            const body = r.request().postDataJSON();
            adopted = body.stages[0].courses[0].course_version_id;
            return r.fulfill({
                json: {
                    ...pinned(),
                    updated_at: savedStamp,
                    stages: [
                        {
                            ...body.stages[0],
                            courses: [
                                { ...body.stages[0].courses[0], name: courseName, course_version_number: 2, pos: 1 },
                            ],
                        },
                    ],
                },
            });
        },
    });
    await page.goto(routesUrl);
    await button(page, '编辑路线').click();
    await button(page, '编辑课程').click();
    await expect(page.locator('.ce-summary')).toContainText('3 章');
    await addChapter(page, '第四章投影');
    expect(checkpoint()).toEqual([3, 3, 3]);
    await noExtra(page);
    expect(api.writes).toEqual([]);
    await button(page, '保存课程').evaluate((b: HTMLButtonElement) => {
        b.click();
        b.click();
    });
    await expect(page.getByRole('heading', { name: '课程详情', level: 1 })).toBeVisible();
    expect(item.chapters).toHaveLength(4);
    expect(checkpoint()).toEqual([4, 3, 3]);
    expect(api.writes.map((w) => w.key)).toEqual([saveDraft, makeAvailable]);
    await button(page, '返回学习路线').click();
    await expect(page.locator('.lr-board:visible')).toContainText('第四章投影');
    await expect(button(page, '保存草稿')).toBeEnabled();
    await expect(button(page, '重新发布')).toBeDisabled();
    await expect(page.getByLabel('前置课程', { exact: true })).toBeDisabled();
    await button(page, '保存草稿').click();
    await expect(page.getByText('路线草稿已保存。')).toBeVisible();
    await expect(button(page, '重新发布')).toBeEnabled();
    expect(api.writes.map((w) => w.key)).toEqual([saveDraft, makeAvailable, draftKey]);
    expect(api.writes[2].payload).toMatchObject({
        expected_updated_at: initialStamp,
        stages: [{ courses: [{ course_id: course.course_id, course_version_id: latest, prerequisite_id: null }] }],
    });
    expect(checkpoint()).toEqual([4, 4, 3]);
    await button(page, '重新发布').click();
    await page.getByRole('dialog').getByRole('button', { name: '确认发布' }).click();
    await expect(page.getByText('学习路线已发布。')).toBeVisible();
    expect(checkpoint()).toEqual([4, 4, 4]);
    expect(api.writes.map((row) => row.key)).toEqual([saveDraft, makeAvailable, draftKey, publishKey]);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('旧任务补设必做和选做，新任务默认必做，进度标记与时长分别保留', async ({ page }) => {
    const tasks = Array.from({ length: 2 }, (_, i) => ({
        task_id: 't' + i,
        name: '旧任务' + i,
        no: String(i + 1),
        description: null,
        estimated_minutes: i ? 30 : null,
        requirement: null,
        counts_toward_progress: i === 1,
        revision: 'a',
    }));
    const item = { ...courseDetail, chapters: [{ ...courseDetail.chapters[0], tasks }] };
    const api = await mockLearningApi(page, {
        [detailKey]: (r) => r.fulfill({ json: item }),
        [saveDraft]: (r) => {
            const body = r.request().postDataJSON();
            body.chapters[0].tasks[2].task_id = 't2';
            return r.fulfill({ json: { ...item, ...body, draft_revision: 'b'.repeat(64) } });
        },
        [makeAvailable]: (r) =>
            r.fulfill({
                status: 201,
                json: {
                    version_id: latest,
                    course_id: course.course_id,
                    version_number: 2,
                    status: 'published',
                    draft_revision: 'b'.repeat(64),
                },
            }),
    });
    await page.goto(url);
    await button(page, '编辑课程').click();
    const choices = page.locator('.ce-task-nature');
    await expect(page.getByText('未设置', { exact: true })).toHaveCount(2);
    await choices.nth(0).click();
    await choices.nth(0).getByRole('combobox').press('Home');
    await choices.nth(0).getByRole('combobox').press('Enter');
    await choices.nth(1).click();
    await choices.nth(1).getByRole('combobox').press('End');
    await choices.nth(1).getByRole('combobox').press('Enter');
    await button(page, '添加任务').click();
    await expect(choices.nth(2)).toContainText('必做');
    await page.getByLabel(/第 3 项任务名称/).fill('新任务');
    const time = page.getByLabel(/第 3 项预计完成时长/);
    await time.fill('1441');
    await button(page, '全部收起').click();
    await button(page, '保存课程').click();
    await expect(time).toBeFocused();
    expect(api.writes).toHaveLength(0);
    await time.fill('60');
    await button(page, '保存课程').click();
    await expect(button(page, '编辑课程')).toBeVisible();
    expect(api.writes).toHaveLength(2);
    expect(api.writes[0].payload).toMatchObject({
        chapters: [
            {
                tasks: [
                    { task_id: 't0', requirement: 'required', estimated_minutes: null, counts_toward_progress: false },
                    { task_id: 't1', requirement: 'optional', estimated_minutes: 30, counts_toward_progress: true },
                    { name: '新任务', requirement: 'required', estimated_minutes: 60, counts_toward_progress: true },
                ],
            },
        ],
    });
    await noExtra(page);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('多路线引用按路线去重，保留仅在已发布安排中的引用，取消保存不写入', async ({ page }) => {
    const api = await mockLearningApi(
        page,
        {
            [firstRouteKey + '/release']: (r) => r.fulfill({ json: release('route-1', routeName) }),
            [secondRouteKey + '/release']: (r) => r.fulfill({ json: release('route-2', secondRoute.name) }),
        },
        true,
    );
    await page.goto(list);
    const refs = page.getByRole('button', { name: /2 条路线/ });
    await refs.click();
    await expect(page.getByText(secondRoute.name, { exact: true })).toBeVisible();
    await refs.click();
    await button(page, courseName).click();
    await button(page, '编辑课程').click();
    await page.getByLabel('课程名称', { exact: true }).fill('变更名称');
    await button(page, '保存课程').click();
    const review = page.getByRole('dialog');
    await expect(review).toContainText('2 条路线');
    await expect(review).toContainText(secondRoute.name);
    await review.getByRole('button', { name: '取消' }).click();
    await expect(page.getByLabel('课程名称', { exact: true })).toHaveValue('变更名称');
    await button(page, '路线管理').click();
    await button(page, '继续编辑').click();
    await expect(page.getByLabel('课程名称', { exact: true })).toHaveValue('变更名称');
    await button(page, '路线管理').click();
    await button(page, '放弃并离开').click();
    await expect(button(page, '编辑路线')).toBeVisible();
    expect(api.writes).toHaveLength(0);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

for (const mode of ['只读', '缺少写入能力']) {
    test(mode + '时没有课程发布、复制或版本选择，拒绝新建直达', async ({ page }) => {
        const api = await mockLearningApi(page, {
            'GET /api/auth/me': (r) =>
                r.fulfill({
                    json: {
                        id: 'reader',
                        name: '回归账号',
                        role: 'admin',
                        write_capabilities: { business_admin: mode !== '只读' },
                    },
                }),
            'GET /api/auth/learning/capabilities': (r) => r.fulfill({ json: { can_create_course: true } }),
        });
        await page.goto(list);
        await expect(button(page, '新建课程')).toBeDisabled();
        await button(page, courseName).click();
        await expect(page.getByRole('heading', { level: 1, name: '课程详情' })).toBeVisible();
        await expect(button(page, '编辑课程')).toHaveCount(0);
        await noExtra(page);
        await page.goto(list + '&create=course');
        await expect(page.getByText('当前账号无权新建课程。')).toBeVisible();
        expect(api.writes).toHaveLength(0);
        expect(api.unexpected).toEqual([]);
    });
}

for (const failure of ['连接中断', '过期目录', '课程不符']) {
    test('路线引用不能确认时拒绝覆盖草稿 · ' + failure, async ({ page }) => {
        const api = await mockLearningApi(page, {
            [firstRouteKey]: (r) => r.fulfill({ json: pinned() }),
            [coursesKey]: (r) =>
                r.fulfill({ json: { items: [{ ...course, latest_version_number: 2 }], next_offset: null } }),
            [detailKey + '/versions']: (r) =>
                failure === '连接中断'
                    ? r.abort('failed')
                    : r.fulfill({
                          json: {
                              next_offset: null,
                              items: [
                                  {
                                      course_id: failure === '课程不符' ? 'other' : course.course_id,
                                      status: 'published',
                                      version_number: failure === '过期目录' ? 1 : 2,
                                      version_id: latest,
                                  },
                              ],
                          },
                      }),
        });
        await page.goto(routesUrl);
        await button(page, '编辑路线').click();
        await button(page, '保存草稿').click();
        await expect(page.locator('.ant-alert-error')).toBeVisible();
        await expect(button(page, '保存草稿')).toBeEnabled();
        expect(api.writes).toEqual([]);
        expect(api.pageErrors).toEqual([]);
    });
}

test('引用未读取和暂时失败时保留课程输入，重试后按两条路线确认', async ({ page }) => {
    let attempts = 0;
    const pending = Promise.withResolvers<void>();
    const api = await mockLearningApi(
        page,
        {
            [secondRouteKey + '/release']: async (r) => {
                if (++attempts === 1) {
                    await pending.promise;
                    return r.fulfill({ status: 503, json: { detail: '暂时不可用' } });
                }
                return r.fulfill({ json: release('route-2', secondRoute.name) });
            },
        },
        true,
    );
    await page.goto(url);
    const save = button(page, '保存课程');
    const input = page.getByLabel('课程名称', { exact: true });
    try {
        await button(page, '编辑课程').click();
        await input.fill('引用待核对');
        await expect.poll(() => attempts).toBe(1);
        await expect(save).toBeDisabled();
    } finally {
        pending.resolve();
    }
    await expect(page.getByText(/路线引用暂时无法读取/)).toBeVisible();
    await expect(save).toBeDisabled();
    await button(page, '重试').click();
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByRole('dialog')).toContainText('2 条路线');
    await button(page, '取消').click();
    await expect(input).toHaveValue('引用待核对');
    expect(api.writes).toEqual([]);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('从章节用浏览器和页内返回，恢复课程展开状态、触发点和位置，退出重置', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.goto(url);
    const basic = page.locator('.ce-basic');
    const groups = page.locator('.admin-fold-item[open]');
    const open = page.locator('[data-open-chapter="chapter-2"]');
    const top = () => page.locator('[data-admin-scroll]').evaluate((e) => e.scrollTop);
    await button(page, '编辑课程').click();
    await expect(groups).toHaveCount(2);
    await basic.locator('summary').click();
    await groups.first().locator('summary').click();
    await expect(groups).toHaveCount(1);
    for (const back of ['浏览器', '返回课程']) {
        await open.scrollIntoViewIfNeeded();
        const before = await top();
        expect(before).toBeGreaterThan(0);
        await open.click();
        await expect(page.getByRole('heading', { name: '章节编辑' })).toBeVisible();
        if (back === '浏览器') await page.goBack();
        else await button(page, '返回课程').click();
        await expect(open).toBeFocused();
        await expect(basic).toHaveJSProperty('open', false);
        await expect(groups).toHaveCount(1);
        await expect(groups).toHaveAttribute('data-section', 'chapter-2');
        await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
    }
    await button(page, '退出').click();
    await expect(button(page, '编辑课程')).toBeVisible();
    await expect(groups).toHaveCount(0);
    await expect(basic).toHaveJSProperty('open', true);
    expect(api.writes).toEqual([]);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});
