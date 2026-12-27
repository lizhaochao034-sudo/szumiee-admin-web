// 回归课程分步保存中断与冲突，核对恢复过程的写入次数。
import { test, expect, type Page } from './isolatedTest';
import { mockLearningApi, courseDetail, button, addChapter, routesUrl, draftKey } from './learningApi';
// 故障只发生在模拟服务里。建课回执丢失后重放同一请求键，已提交的草稿和版本可供回读。
type RecoveryFault = 'create' | 'read' | 'save' | 'conflict' | 'publish' | 'refuse' | 'normal' | 'rejectActivation';

async function mockInterruptedCourse(page: Page, fault: RecoveryFault) {
    const id = 'recovery-course';
    const path = '/api/auth/learning/courses/' + id;
    const writes = { creates: [] as Record<string, unknown>[], saves: 0, publishes: 0 };
    const version = {
        course_id: id,
        status: 'published',
        version_id: '00000000-0000-4000-8000-000000000012',
        version_number: 1,
        name: '中断恢复课程',
        draft_revision: 'after-publish',
    };
    let detail = {
        ...courseDetail,
        course_id: id,
        name: version.name,
        status: 'draft',
        draft_revision: 'initial',
        level: '初阶',
        chapter_count: 0,
        chapters: [],
        material_notes: null,
    };
    let reads = 0;
    const api = await mockLearningApi(page, {
        'GET /api/auth/learning/capabilities': (r) =>
            r.fulfill({ json: { can_create_course: true, can_write_course_versions: true, can_write_routes: true } }),
        'POST /api/auth/learning/courses': (r) => {
            const body = r.request().postDataJSON();
            writes.creates.push(body);
            if (fault === 'create' && writes.creates.length === 1) return r.abort('connectionreset');
            const { draft_revision: unused, ...course } = detail;
            expect(unused).toBe('initial');
            return r.fulfill({ status: 201, json: course });
        },
        ['GET ' + path]: (r) => {
            if (fault === 'read' && reads++ === 0) return r.fulfill({ status: 503, json: { detail: '回读中断' } });
            return r.fulfill({ json: detail });
        },
        ['PUT ' + path + '/draft']: (r) => {
            const body = r.request().postDataJSON();

            writes.saves++;
            if (fault === 'refuse' && writes.saves === 1) {
                return r.fulfill({ status: 422, json: { detail: '模拟正文拒绝' } });
            }
            if (body.expected_revision !== detail.draft_revision) {
                return r.fulfill({ status: 409, json: { detail: '过期修订' } });
            }
            detail = {
                ...detail,
                ...body,
                chapter_count: body.chapters.length,
                chapters: body.chapters.map((row: object, i: number) => ({
                    ...row,
                    chapter_id: 'ch' + i,
                    no: String(i + 1),
                })),
                draft_revision: 'ready',
            };
            if (fault === 'conflict') detail.name = '其他管理员的修订';
            if (fault === 'save' || fault === 'conflict') return r.abort('connectionreset');
            return r.fulfill({ json: detail });
        },
        ['GET ' + path + '/versions']: (r) =>
            r.fulfill({ json: { items: writes.publishes ? [version] : [], next_offset: null } }),
        ['POST ' + path + '/versions']: (r) => {
            if (fault === 'rejectActivation' && !reads++) {
                return r.fulfill({ status: 422, json: { detail: '暂时无法提交' } });
            }
            writes.publishes++;
            detail = { ...detail, status: 'active', draft_revision: version.draft_revision };
            if (fault === 'publish') return r.abort('connectionreset');
            return r.fulfill({ status: 201, json: version });
        },
        ['GET ' + path + '/versions/' + version.version_id]: (r) =>
            r.fulfill({ json: { ...version, snapshot: detail } }),
        ['GET ' + path + '/assignments']: (r) => r.fulfill({ json: { items: [], can_write: false } }),
    });

    return { ...api, ...version, id, counts: writes };
}

const editor = (page: Page) => page.getByRole('heading', { level: 1, name: '新建课程' });
const save = (page: Page) => button(page, '保存课程').click();
const alert = (page: Page) => page.locator('.ce-feedback');
async function enter(page: Page, stage: boolean) {
    if (stage) {
        await page.goto(routesUrl);
        await button(page, '编辑路线').click();
        await button(page, '新建课程').click();
    } else await page.goto(routesUrl + '?view=courses&create=course');
    await expect(editor(page)).toBeVisible();
    await page.getByLabel('课程名称', { exact: true }).fill('中断恢复课程');
    await page.getByLabel('课程简介', { exact: true }).fill('不写入浏览器存储的课程正文');
    await addChapter(page, '新章');
}
async function done(page: Page, stage: boolean) {
    if (stage) await expect(page.getByText(/课程已保存并加入路线草稿/)).toBeVisible();
    else {
        await expect(page).toHaveURL(/course=recovery-course/);
        await expect(page.getByRole('heading', { name: '课程详情', level: 1 })).toBeVisible();
        expect(page.url()).not.toContain('version=');
    }
    await expect(button(page, '保存为可用版本')).toHaveCount(0);
}
for (const stage of [true, false]) {
    const source = stage ? '路线内' : '独立';
    test(source + '建课回执丢失后跨刷新沿用原请求标识', async ({ page }) => {
        const api = await mockInterruptedCourse(page, 'create');
        await enter(page, stage);
        await save(page);
        await expect(alert(page)).toContainText('未能确认课程是否已创建');
        const stored = await page.evaluate(() => JSON.stringify(sessionStorage));
        expect(stored).not.toContain(api.name);
        expect(stored).not.toContain('不写入浏览器存储的课程正文');
        await page.reload();
        await enter(page, stage);
        await save(page);
        await done(page, stage);
        expect(api.counts.creates).toHaveLength(2);
        const [first, retry] = api.counts.creates;
        expect(first.client_request_id).toMatch(/^[0-9a-f-]{36}$/);
        expect(retry).toEqual(first);
        expect(api.counts.saves).toBe(1);
        expect(api.counts.publishes).toBe(1);
        expect(api.pageErrors).toEqual([]);
    });
    for (const fault of ['normal', 'read', 'save', 'refuse', 'publish', 'rejectActivation'] as const) {
        test(source + '建课仅重试缺失步骤，首次启用换凭据 · ' + fault, async ({ page }) => {
            const api = await mockInterruptedCourse(page, fault);
            await enter(page, stage);
            await save(page);
            if (fault !== 'normal') {
                await expect(alert(page)).toBeVisible();
                if (fault === 'refuse') await expect(alert(page)).toContainText('模拟正文拒绝');
                await expect(page.getByLabel('课程简介', { exact: true })).toHaveValue('不写入浏览器存储的课程正文');
                await save(page);
            }
            await done(page, stage);
            expect(api.counts.creates).toHaveLength(1);
            expect(api.counts.saves).toBe(fault === 'refuse' ? 2 : 1);
            expect(api.counts.publishes).toBe(1);
            expect(api.pageErrors).toEqual([]);
            expect(api.writes.some(({ key }) => key.includes('/routes/'))).toBe(false);
            if (stage) {
                await button(page, '保存草稿').click();
                await expect(page.getByText('路线草稿已保存。')).toBeVisible();
                const drafts = api.writes.filter(({ key }) => key === draftKey);
                expect(drafts).toHaveLength(1);
                expect(drafts[0].payload).toMatchObject({
                    stages: [
                        {
                            courses: [
                                { course_id: 'course-1' },
                                { course_id: api.id, course_version_id: api.version_id },
                            ],
                        },
                    ],
                });
            }
            expect(api.unexpected).toEqual([]);
        });
    }
    test(source + '断开后刷新仅恢复服务端内容', async ({ page }) => {
        const api = await mockInterruptedCourse(page, stage ? 'publish' : 'save');
        await enter(page, stage);
        await save(page);
        await expect(alert(page)).toBeVisible();
        await page.reload();
        await expect(page.getByLabel('课程名称', { exact: true })).toHaveValue(api.name);
        await expect(page.getByLabel('课程简介', { exact: true })).toHaveValue('不写入浏览器存储的课程正文');
        await save(page);
        await done(page, stage);
        expect(api.counts.creates).toHaveLength(1);
        expect(api.counts.saves).toBe(1);
        expect(api.counts.publishes).toBe(1);
        expect(api.pageErrors).toEqual([]);
    });
}

test('其他管理员更改过课程时不覆盖，不确认可用也不更新路线', async ({ page }) => {
    const api = await mockInterruptedCourse(page, 'conflict');
    await enter(page, false);
    await save(page);
    await expect(alert(page)).toBeVisible();
    await save(page);
    await expect(alert(page)).toContainText('服务端课程已变化');
    expect(api.counts.creates).toHaveLength(1);
    expect(api.counts.saves).toBe(1);
    expect(api.counts.publishes).toBe(0);
});
test('建课请求冲突不换键，放弃并离开后才允许另建', async ({ page }) => {
    const keys: string[] = [];
    await mockLearningApi(page, {
        'POST /api/auth/learning/courses': (r) => {
            keys.push(r.request().postDataJSON().client_request_id);
            return r.fulfill({ status: 409, json: { detail: '请核对原课程' } });
        },
    });
    await enter(page, false);
    for (let i = 0; i < 2; i++) {
        await save(page);
        await expect(alert(page)).toContainText('请核对原课程');
    }
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    await button(page, '取消').click();
    await button(page, '放弃并离开').click();
    await expect(editor(page)).toHaveCount(0);
    await enter(page, false);
    await save(page);
    await expect(alert(page)).toContainText('请核对原课程');
    expect(keys).toHaveLength(3);
    expect(keys[2]).not.toBe(keys[0]);
});
test('改换登录账号不回读其他管理员的未完成课程', async ({ page }) => {
    const api = await mockInterruptedCourse(page, 'read');
    await enter(page, false);
    await save(page);
    await expect(alert(page)).toBeVisible();
    await page.route('**/api/auth/me', (r) =>
        r.fulfill({
            json: {
                id: 'other',
                name: '另一个测试账号',
                role: 'super_admin',
                write_capabilities: { business_admin: true },
            },
        }),
    );
    await page.reload();
    await expect(page.getByLabel('课程名称', { exact: true })).toHaveValue('');
    expect(api.requests.filter((key) => key.endsWith('/' + api.id))).toHaveLength(1);
});
