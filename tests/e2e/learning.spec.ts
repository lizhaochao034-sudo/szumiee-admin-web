// V21 路线只维护当前草稿，已发布快照由引用统计读取。保存和发布分别断言。
import { expect, test, type Page } from './isolatedTest';
import {
    mockLearningApi,
    button,
    switchRoute,
    courseName,
    course,
    courseDetail,
    routeName,
    routesUrl,
    firstRouteKey,
    secondRouteKey,
    thirdRouteKey,
    secondRoute,
    detailKey,
    coursesKey,
    routesKey,
    initialStamp,
    savedStamp,
    rosterRevision,
    draftKey,
    publishKey,
} from './learningApi';

async function removeFromDraft(page: Page) {
    await button(page, '编辑路线').click();
    await button(page, '移除课程').click();
    await button(page, '确认移除').click();
    await expect(button(page, '保存草稿')).toBeEnabled();
}

test('编排只改本路线，保存带初始时间，刷新后读回，课程库原件保留', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.goto(routesUrl);
    const publish = button(page, '发布');
    await expect(publish).toBeEnabled();
    await removeFromDraft(page);
    await expect(publish).toBeDisabled();
    expect(api.writes).toHaveLength(0);
    await button(page, '保存草稿').click();
    await expect(page.getByText('路线草稿已保存。')).toBeVisible();
    expect(api.writes).toEqual([
        {
            key: draftKey,
            payload: {
                name: routeName,
                period: '2026-2027',
                description: '',
                expected_updated_at: initialStamp,
                stages: [{ stage_id: 'stage-1', level: '初阶', courses: [] }],
            },
        },
    ]);
    await page.reload();
    await expect(page.locator('.lr-board').getByText('当前阶段暂无课程', { exact: true })).toBeVisible();
    await button(page, '课程库').click();
    await expect(button(page, courseName)).toBeVisible();
    expect(api.writes).toHaveLength(1);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('离开未保存路线可以取消，确认放弃不会改课程和路线', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.goto(routesUrl);
    await removeFromDraft(page);
    await button(page, '课程库').click();
    const leave = page.getByRole('dialog', { name: '离开路线编辑？' });
    await leave.getByRole('button', { name: '继续编辑' }).click();
    await expect(leave).toBeHidden();
    await expect(button(page, '保存草稿')).toBeEnabled();
    await button(page, '课程库').click();
    await button(page, '放弃并离开').click();
    await expect(button(page, courseName)).toBeVisible();
    await button(page, '路线管理').click();
    await expect(page.locator('.lr-board').getByText('回归章节一', { exact: true })).toBeVisible();
    expect(api.writes).toEqual([]);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('归档先展示当前路线概况，必填原因，取消不发送请求', async ({ page }) => {
    const api = await mockLearningApi(page);
    await page.goto(routesUrl);
    await expect(button(page, '适用成员 · 0人')).toBeEnabled();
    await button(page, '删除路线').click();
    const dialog = page.getByRole('dialog', { name: '删除整条学习路线' });
    await expect(dialog.getByLabel('路线概况').locator('dd')).toHaveText(['2026-2027', '1', '1', '0']);
    await expect(dialog.getByLabel('归档原因')).toBeVisible();
    await expect(button(page, '确认删除路线')).toBeDisabled();
    await button(page, '取消').click();
    await expect(dialog).toBeHidden();
    await expect(button(page, '删除路线')).toBeFocused();
    await button(page, '删除路线').click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await button(page, '添加路线').click();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await button(page, '取消').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(api.writes).toEqual([]);
});

test('发布收到 409 时提示冲突并保持未发布', async ({ page }) => {
    const api = await mockLearningApi(page, {
        // 模拟服务端拒绝过期发布版本，供页面展示冲突提示。
        [publishKey]: (interception) => interception.fulfill({ status: 409, json: {} }),
    });
    await page.goto(routesUrl);
    const publish = page.getByRole('button', { name: '发布', exact: true });
    await expect(publish).toBeEnabled();
    await publish.click();
    const dialog = page.getByRole('dialog', { name: '发布学习路线' });
    await expect(dialog.getByLabel('路线概况').locator('dd')).toHaveText(['2026-2027', '1', '1', '0']);
    expect(api.writes).toEqual([]);
    await dialog.getByRole('button', { name: '确认发布', exact: true }).click();
    await expect(page.getByText('路线或名单已被更新，请重新读取后核对。')).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: '重新发布', exact: true })).toHaveCount(0);
    await expect(page.getByText('学习路线已发布。')).toHaveCount(0);
    expect(api.writes).toEqual([
        {
            key: publishKey,
            payload: {
                expected_updated_at: initialStamp,
                expected_revision: rosterRevision,
            },
        },
    ]);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('路线目录按选中项读取，点击标题和浏览器返回均保持来源', async ({ page }) => {
    const api = await mockLearningApi(page, {}, true);
    await page.goto(routesUrl + '?route=route-2');
    await expect(page.locator('.lr-route-current')).toHaveText(secondRoute.name);
    await expect(button(page, '编辑路线')).toBeEnabled();
    const reads = () => api.requests.filter((key) => [firstRouteKey, secondRouteKey, thirdRouteKey].includes(key));
    expect(reads()).toEqual([secondRouteKey]);
    await page.locator('.lr-route-choice').click();
    await expect(page.locator('.lr-route-option')).toHaveCount(3);
    await expect(page.locator('.lr-route-option[aria-current]')).toHaveText(secondRoute.name);
    await page.locator('.lr-route-option').getByText(routeName, { exact: true }).click();
    await expect(page.locator('.lr-board').getByText('回归章节一', { exact: true })).toBeVisible();
    expect(reads()).toEqual([secondRouteKey, firstRouteKey]);
    for (const browser of [true, false]) {
        await page.getByRole('link', { name: '查看课程详情：' + courseName }).click();
        await expect(page).toHaveURL(/routeSource=route-1/);
        await expect(button(page, '返回学习路线')).toBeVisible();
        if (browser) await page.goBack();
        else await button(page, '返回学习路线').click();
        await expect(page.locator('.lr-route-current')).toHaveText(routeName);
        await expect(button(page, '编辑路线')).toBeEnabled();
    }
    expect(api.writes).toEqual([]);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

test('单条路线读取失败只重试当前路线', async ({ page }) => {
    let count = 0;
    const api = await mockLearningApi(
        page,
        {
            [secondRouteKey]: (r) =>
                ++count === 1
                    ? r.fulfill({ status: 503, json: { detail: '模拟失败' } })
                    : r.fulfill({ json: secondRoute }),
        },
        true,
    );
    await page.goto(routesUrl);
    await expect(button(page, '编辑路线')).toBeEnabled();
    await switchRoute(page, secondRoute.name);
    const retry = page.getByRole('alert').getByRole('button', { name: /重\s*试/ });
    await expect(retry).toBeVisible();
    await expect(button(page, '编辑路线')).toBeDisabled();
    const observed = () =>
        api.requests.filter((key) =>
            [routesKey, coursesKey, firstRouteKey, secondRouteKey, thirdRouteKey].includes(key),
        );
    const before = observed();
    await retry.click();
    await expect(button(page, '编辑路线')).toBeEnabled();
    expect(observed()).toEqual([...before, secondRouteKey]);
    expect(api.writes).toEqual([]);
    expect(api.unexpected).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});

for (const returnFirst of [false, true]) {
    test('迟到的路线详情不覆盖新请求 · ' + (returnFirst ? '再次选择原路线' : '快速切换路线'), async ({ page }) => {
        const slow = Promise.withResolvers<void>();
        let count = 0;
        const api = await mockLearningApi(
            page,
            {
                [secondRouteKey]: async (r) => {
                    const n = ++count;
                    if (n === 1) await slow.promise;
                    await r
                        .fulfill({
                            json: {
                                ...secondRoute,
                                stages: [{ stage_id: 's', level: n === 1 ? '高阶' : '中阶', courses: [] }],
                            },
                        })
                        .catch(() => undefined);
                },
            },
            true,
        );
        try {
            await page.goto(routesUrl);
            await expect(button(page, '编辑路线')).toBeEnabled();
            await switchRoute(page, secondRoute.name);
            await expect(page.getByText('正在加载路线详情…')).toBeVisible();
            await expect(button(page, '编辑路线')).toBeDisabled();
            await switchRoute(page, routeName);
            await expect(button(page, '编辑路线')).toBeEnabled();
            if (returnFirst) {
                await switchRoute(page, secondRoute.name);
                await expect(button(page, '编辑路线')).toBeEnabled();
            }
            slow.resolve();
            await expect(page.locator('.lr-route-current')).toHaveText(returnFirst ? secondRoute.name : routeName);
            await expect(page.getByRole('group', { name: '选择阶段' })).toContainText(returnFirst ? '中阶' : '初阶');
            expect(count).toBe(returnFirst ? 2 : 1);
            expect(api.writes).toEqual([]);
            expect(api.unexpected).toEqual([]);
            expect(api.pageErrors).toEqual([]);
        } finally {
            slow.resolve();
        }
    });
}

test('课程详情与引用分别重试，失败不重发目录请求', async ({ page }) => {
    let tries = 0,
        refs = 0;
    const api = await mockLearningApi(page, {
        [detailKey]: (r) =>
            ++tries === 1
                ? r.fulfill({ status: 503, json: { detail: '详情暂不可用' } })
                : r.fulfill({ json: courseDetail }),
        [routesKey]: (r) =>
            ++refs === 1
                ? r.fulfill({ status: 503, json: { detail: '引用暂不可用' } })
                : r.fulfill({ json: { items: [], next_offset: null } }),
    });
    await page.goto(routesUrl + '?view=courses&course=course-1');
    const retry = page.getByRole('alert').getByRole('button', { name: /^重\s*试$/ });
    await expect(retry).toBeVisible();
    const baseline = api.requests.filter((k) => [coursesKey, routesKey].includes(k));
    await retry.click();
    await expect(button(page, '编辑课程')).toBeVisible();
    expect(api.requests.filter((k) => [coursesKey, routesKey].includes(k))).toEqual(baseline);
    await button(page, '编辑课程').click();
    await page
        .getByRole('alert')
        .getByRole('button', { name: /^重\s*试$/ })
        .click();
    await expect.poll(() => refs).toBe(2);
    expect(tries).toBe(2);
    expect(api.writes).toEqual([]);
    expect(api.pageErrors).toEqual([]);
});
test('课程目录二次确认停用与启用，刷新后回读状态', async ({ page }) => {
    const patch = 'PATCH /api/auth/learning/courses/course-1/availability';
    let item = { ...course, updated_at: initialStamp, latest_version_number: 1 };
    let mayManage = true;
    const api = await mockLearningApi(page, {
        'GET /api/auth/me': (request) =>
            request.fulfill({
                json: {
                    id: 'qa',
                    name: '测试管理员',
                    role: 'super_admin',
                    write_capabilities: { business_admin: true },
                },
            }),
        'GET /api/auth/learning/capabilities': (request) =>
            request.fulfill({
                json: {
                    can_manage_course_availability: mayManage,
                },
            }),
        [coursesKey]: (request) => request.fulfill({ json: { items: [item], next_offset: null } }),
        [patch]: (request) => {
            const { disabled } = request.request().postDataJSON() as { disabled: boolean };
            item = { ...item, status: disabled ? 'disabled' : 'active', updated_at: savedStamp };
            return request.fulfill({ json: item });
        },
    });

    await page.goto(routesUrl + '?view=courses');
    const row = page.getByRole('row').filter({ hasText: courseName });
    const stop = row.getByRole('button', { name: '停用', exact: true });
    const start = row.getByRole('button', { name: '启用', exact: true });
    const dialog = page.getByRole('dialog', { name: /确认停用/ });

    await stop.click();
    await dialog.getByRole('button', { name: '取消' }).click();
    expect(api['writes']).toEqual([]);
    await stop.click();
    await dialog.getByRole('button', { name: '停用', exact: true }).click();
    await expect(row.getByText('已停用', { exact: true })).toBeVisible();
    await page.reload();
    await expect(row.getByText('已停用', { exact: true })).toBeVisible();
    await start.click();
    await page
        .getByRole('dialog', { name: /确认启用/ })
        .getByRole('button', { name: '启用', exact: true })
        .click();
    await expect(row.getByText('已启用', { exact: true })).toBeVisible();
    expect(api['writes']).toEqual([
        { key: patch, payload: { disabled: true, expected_updated_at: initialStamp } },
        { key: patch, payload: { disabled: false, expected_updated_at: savedStamp } },
    ]);
    mayManage = false;
    await page.reload();
    await expect(row.getByRole('button', { name: courseName })).toBeVisible();
    await expect(stop).toHaveCount(0);
    expect(api['unexpected']).toEqual([]);
    expect(api['pageErrors']).toEqual([]);
});
