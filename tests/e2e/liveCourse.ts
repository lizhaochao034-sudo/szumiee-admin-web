// 只在已将请求转至一次性回环 API 的课程测试中，交叉核对页面操作与接口回读。
import { expect, type Page } from '@playwright/test';

const coursePath = '/api/auth/learning/courses/c';

// 通过页面会话和现有隔离拦截器读取课程、技术快照或目录，保持正式界面不显示版本入口。
export async function readIsolatedCourse(page: Page, suffix = '') {
    const data = await page.evaluate(async (url) => {
        const res = await fetch(url, { cache: 'no-store' });
        return { status: res.status, body: await res.json() };
    }, coursePath + suffix);
    expect(data.status).toBe(200);
    return data.body;
}

// 一次保存应依次确认整课正文和可用内容，保持路线等待单独发布。
export async function saveIsolatedCourse(page: Page, chapter = false) {
    const writes: import('@playwright/test').Response[] = [];
    const record = (response: import('@playwright/test').Response) => {
        const path = new URL(response.url()).pathname;
        if (response.request().method() !== 'GET' && path.startsWith('/api/auth/learning/')) writes.push(response);
    };
    page.on('response', record);
    try {
        const button = page.getByRole('button', { name: chapter ? '保存章节' : '保存课程', exact: true });
        await expect(button).toBeEnabled();
        await button.click();
        await expect
            .poll(
                async () => ({
                    calls: writes.map((r) => [r.request().method(), new URL(r.url()).pathname, r.status()]),
                    errors: await page.locator('.ce-feedback .ant-alert-error').allInnerTexts(),
                }),
                { timeout: 8000 },
            )
            .toEqual({
                calls: [
                    ['PUT', coursePath + '/draft', 200],
                    ['POST', coursePath + '/versions', 201],
                ],
                errors: [],
            });
        const [draft, snapshot] = writes;
        const result = await snapshot.json();
        expect(result.version_id).toBeTruthy();
        expect(snapshot.request().postDataJSON().expected_revision).toBe((await draft.json()).draft_revision);
        await expect(page.getByRole('heading', { level: 1, name: chapter ? '章节详情' : '课程详情' })).toBeVisible();
        expect(writes).toHaveLength(2);
        await expect(page.getByRole('button', { name: /查看版本|发布当前已保存草稿/ })).toHaveCount(0);
        return { id: result.version_id as string, payload: draft.request().postDataJSON(), draft: await draft.json() };
    } finally {
        page.off('response', record);
    }
}
