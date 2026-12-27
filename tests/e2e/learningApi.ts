// 学习工作区的隔离请求、目录和草稿样例。
/** 借助逐用例隔离的模拟 API，验证草稿、发布冲突、目录和详情加载及章节任务修读要求。 */

import { expect, type Page, type Route } from './isolatedTest';

const routesUrl = '/learning/routes';
const routeName = '回归学习路线';
const courseName = '回归课程';
const initialStamp = '2026-01-01T00:00:00Z';
const savedStamp = '2026-01-02T00:00:00Z';
const rosterRevision = 'recipients-1';
const course = {
    course_id: 'course-1',
    name: courseName,
    status: 'active',
    chapter_count: 2,
    updated_at: initialStamp,
};
const routePath = '/api/auth/learning/routes/route-1';
const secondRoute = {
    route_id: 'route-2',
    name: '回归进阶路线',
    period: '2026-2027',
    description: '第二条路线独有的详情说明',
    status: 'draft',
    updated_at: initialStamp,
    stages: [{ stage_id: 'stage-2', level: '中阶', courses: [] }],
};
const thirdRoute = { ...secondRoute, route_id: 'route-3', name: '回归备选路线', stages: [] };
const firstRouteKey = 'GET ' + routePath;
const secondRouteKey = 'GET /api/auth/learning/routes/route-2';
const thirdRouteKey = 'GET /api/auth/learning/routes/route-3';
const draftKey = 'PUT ' + routePath + '/draft';
const publishKey = 'POST ' + routePath + '/publish';
const routesKey = 'GET /api/auth/learning/routes';
const coursesKey = 'GET /api/auth/learning/courses';
const detailKey = coursesKey + '/course-1';

type MockHandler = (request: Route) => Promise<void>;

/**
 * 在浏览器上下文中安装学习工作区的模拟 API。
 * 每个用例持有独立的路线、请求记录和异常响应。未知接口直接返回错误，并在用例收尾时报告。
 *
 * @param page 当前用例拥有的浏览器页面，以其上下文隔离模拟数据和会话。
 * @param overrides 按「方法 + 路径」替换个别响应，供失败和重试用例控制请求时序。
 * @param additionalRoutes 是否在路线目录中准备两条可独立读取详情的备选路线。
 * @returns 按接口记录请求次数和写入体，供用例核对行为及并发令牌。
 */
async function mockLearningApi(page: Page, overrides: Record<string, MockHandler> = {}, additionalRoutes = false) {
    const requests: string[] = [];
    const writes: { key: string; payload: unknown }[] = [];
    const unexpected: string[] = [];
    const pageErrors: string[] = [];
    let draft = {
        route_id: 'route-1',
        name: routeName,
        period: '2026-2027',
        description: '',
        status: 'draft',
        updated_at: initialStamp,
        stages: [
            { stage_id: 'stage-1', level: '初阶', courses: [{ course_id: course.course_id, prerequisite_id: null }] },
        ],
    };

    page.on('pageerror', (error) => pageErrors.push(error.message));
    // 在测试用例覆写响应前记录实际写入，以便断言失败请求。
    await page.context().route('**/api/**', async (interception) => {
        const request = interception.request();
        const key = request.method() + ' ' + new URL(request.url()).pathname;
        requests.push(key);
        if (request.method() !== 'GET') writes.push({ key, payload: request.postDataJSON() });
        if (overrides[key]) return overrides[key](interception);

        switch (key) {
            case 'GET /api/auth/me':
                return interception.fulfill({
                    json: {
                        id: 'qa',
                        name: '测试管理员',
                        role: 'super_admin',
                        write_capabilities: { business_admin: true },
                    },
                });
            case 'GET /api/auth/learning/capabilities':
                return interception.fulfill({
                    json: {
                        can_write_routes: true,
                        can_write_course_versions: true,
                        can_manage_course_availability: true,
                        can_create_course: true,
                    },
                });
            // 目录只返回摘要，视图需从详情接口读取阶段与课程。
            case routesKey: {
                const routes = additionalRoutes ? [draft, secondRoute, thirdRoute] : [draft];
                const items = routes.map(({ route_id, name, period, status, updated_at }) => ({
                    route_id,
                    name,
                    period,
                    status,
                    updated_at,
                }));
                return interception.fulfill({ json: { items, next_offset: null } });
            }
            case secondRouteKey:
                return interception.fulfill({ json: secondRoute });
            case thirdRouteKey:
                return interception.fulfill({ json: thirdRoute });
            case firstRouteKey:
                return interception.fulfill({ json: draft });
            case firstRouteKey + '/release':
            case secondRouteKey + '/release':
            case thirdRouteKey + '/release':
                return interception.fulfill({ status: 404, json: { detail: '路线尚未发布' } });
            case coursesKey:
                return interception.fulfill({ json: { items: [course], next_offset: null } });
            case detailKey:
                return interception.fulfill({ json: courseDetail });
            case detailKey + '/versions':
                return interception.fulfill({ json: { items: [], next_offset: null } });
            case detailKey + '/assignments':
                return interception.fulfill({ json: { items: [], can_write: false } });
            case firstRouteKey + '/recipients':
            case secondRouteKey + '/recipients':
            case thirdRouteKey + '/recipients':
                return interception.fulfill({
                    json: {
                        revision: rosterRevision,
                        published_at: null,
                        published_updated_at: null,
                        students: [],
                        next_offset: null,
                    },
                });
            // 模拟服务端清理名称首尾空格并返回新时间戳，供用例验证保存后的回读。
            case draftKey: {
                const input: Pick<typeof draft, 'name' | 'description' | 'period' | 'stages'> = request.postDataJSON();
                draft = {
                    ...draft,
                    name: input.name.trim(),
                    description: input.description,
                    period: input.period,
                    stages: input.stages,
                    updated_at: savedStamp,
                };
                return interception.fulfill({ json: draft });
            }
            default:
                unexpected.push(key);
                return interception.fulfill({ status: 501, json: { detail: '未配置模拟接口：' + key } });
        }
    });

    return { requests, writes, unexpected, pageErrors };
}

const courseDetail = {
    ...course,
    draft_revision: 'a'.repeat(64),
    level: '初阶',
    description: null,
    periods: ['2026-2027'],
    materials: [],
    chapters: [
        { chapter_id: 'chapter-1', name: '回归章节一', no: '1', tasks: [] },
        { chapter_id: 'chapter-2', name: '回归章节二', no: '2', tasks: [] },
    ],
};
export {
    routesUrl,
    routeName,
    courseName,
    initialStamp,
    savedStamp,
    rosterRevision,
    course,
    routePath,
    secondRoute,
    thirdRoute,
    firstRouteKey,
    secondRouteKey,
    thirdRouteKey,
    draftKey,
    publishKey,
    routesKey,
    coursesKey,
    detailKey,
    mockLearningApi,
    courseDetail,
    type MockHandler,
};
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export async function switchRoute(page: Page, name: string) {
    await page.locator('.lr-route-choice').click();
    await page.locator('.lr-route-option').getByText(name, { exact: true }).click();
    await expect(page.locator('.lr-route-current')).toHaveText(name);
}
export async function addChapter(page: Page, name: string) {
    await button(page, '新增章节').first().click();
    const modal = page.getByRole('dialog', { name: '新增章节' });
    await modal.getByLabel('章节名称').fill(name);
    await modal.getByRole('button', { name: '确定' }).click();
    await expect(modal).toBeHidden();
    await button(page, '返回课程').click();
}
