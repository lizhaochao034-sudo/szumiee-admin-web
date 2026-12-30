// 回归成员批量录入的校验、导入预检与取消回焦。
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function enterRows(page: Page, value: string) {
    const lines = value.split(/\r?\n/);
    for (const [i, line] of lines.entries()) {
        if (i >= 5) await page.locator('[data-act=add]').click();
        for (const [j, v] of line.split('\t').entries()) await page.locator('#entry-' + i + '-' + j).fill(v);
    }
}
async function openForm(page: Page, search = '') {
    await page.goto('/people/members' + search);
    await page.getByRole('button', { name: '生成账号', exact: true }).click();
}
test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith('/me'))
            return route.fulfill({
                json: {
                    id: '1',
                    name: '测试管理员',
                    role: 'super_admin',
                    write_capabilities: { business_admin: true, member_account_import: true, member_write: true },
                },
            });
        if (path.endsWith('/overview')) return route.fulfill({ json: { members: 1, schools: 1 } });
        if (path.endsWith('/members'))
            return route.fulfill({
                json: {
                    items: [
                        {
                            account_id: 'm1',
                            name: '甲同学',
                            username: '00021',
                            roles: ['student'],
                            association_status: 'in_association',
                            school: '学校',
                        },
                    ],
                    matched_count: 1,
                    next_offset: null,
                },
            });
        if (path.endsWith('/camps')) return route.fulfill({ json: { years: [2026, 2025] } });
        return route.fulfill({ status: 404, json: {} });
    });
});

test('连续录入、局部校验、首错定位和批删', async ({ page }) => {
    await page.setViewportSize({ width: 780, height: 540 });
    await openForm(page);
    const field = (id: string) => page.locator('#entry-' + id);
    const action = (name: string) => page.locator('[data-act="' + name + '"]').first();
    await expect(action('drop')).toBeDisabled();
    const lines = Array.from({ length: 22 }, (_, i) =>
        ['成员' + i, String(i).padStart(5, '0'), '学校', '2026', i >= 20 ? '' : '专业'].join('\t'),
    );
    await enterRows(page, lines.join('\r\n'));
    await expect(field('0-1')).toHaveValue('00000');
    await field('0-4').focus();
    await page.keyboard.press('Tab');
    await expect(field('1-0')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(field('0-4')).toBeFocused();
    await action('check').click();
    await expect(field('20-4')).toBeFocused();
    await expect(field('20-4')).toBeInViewport({ ratio: 0.95 });
    await field('20-4').fill('专业');
    await expect(field('21-4')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('选择第1行', { exact: true }).check();
    await expect(page.locator('thead input[type=checkbox]')).toHaveJSProperty('indeterminate', true);
    await action('drop').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.destructive')).toHaveCSS('color', 'rgb(180, 36, 45)');
    await expect(dialog.locator('.destructive')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(dialog.getByText('取消')).not.toHaveCSS('color', 'rgb(180, 36, 45)');
    await dialog.getByText('取消').click();
    await expect(field('0-1')).toHaveValue('00000');
    await action('drop').click();
    await dialog.getByText('确认删除').click();
    await expect(field('21-4')).toHaveAttribute('aria-label', '第21行专业');
    await expect(field('21-4')).toHaveAttribute('aria-invalid', 'true');
    await action('add').click();
    await expect(field('22-0')).toBeFocused();
    await page.locator('thead input[type=checkbox]').check();
    await action('drop').click();
    await dialog.getByText('确认删除').click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(action('drop')).toBeDisabled();
});

test('真实工作簿回导、重复追加拦截、服务端逐格预检及只读复核', async ({ page }) => {
    await openForm(page);
    const action = (name: string) => page.locator('[data-act="' + name + '"]').first();
    await enterRows(page, '小甲\t00012\t学校\t2026\t专业\n小乙\t00013\t学校\t2026\t专业');
    await expect(page.locator('#entry-0-1')).toHaveValue('00012');
    const download = page.waitForEvent('download');
    await action('export').click();
    const book = {
        name: '名单.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: await readFile(await (await download).path()),
    };
    const file = page.locator('#member-enrollment input[type=file]');
    await file.setInputFiles(book);
    const upload = page.getByRole('dialog', { name: '导入成员名单' });
    await expect(upload).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(upload).toBeHidden();
    await expect(action('import')).toBeFocused();
    await expect(page.locator('#entry-0-1')).toHaveValue('00012');
    await file.setInputFiles(book);
    await page.getByText('追加', { exact: true }).click();
    await expect(page.locator('#enroll-status')).toContainText('重复');
    await file.setInputFiles(book);
    await page.getByText('覆盖', { exact: true }).click();
    const inputs = page.locator('input[id^="entry-"]');
    await expect(inputs).toHaveCount(10);
    await expect(inputs.nth(1)).toHaveValue('00012');
    let runs = 0;
    await page.route('**/member-account-imports/preview', (route) => {
        runs++;
        return route.fulfill({
            json: {
                preview_id: 'p',
                can_confirm: true,
                valid: runs > 1,
                items: [2, 1].map((row_number) => ({
                    row_number,
                    issues: runs === 1 ? [{ field: 'username', code: 'existing_username' }] : [],
                })),
            },
        });
    });
    await action('check').click();
    await expect(inputs.nth(1)).toBeFocused();
    await inputs.nth(1).fill('00014');
    await expect(inputs.nth(6)).toHaveAttribute('aria-invalid', 'true');
    await inputs.nth(6).fill('00015');
    await action('check').click();
    await expect(inputs.first()).toHaveJSProperty('readOnly', true);
    await action('edit').click();
    await expect(inputs.nth(1)).toHaveValue('00014');
    await expect(inputs.first()).toBeEditable();
});

test('成员搜索、批量弹窗、生成账号离开保护及多尺寸布局', async ({ page }) => {
    await page.goto('/people/members');
    const search = page.getByLabel('搜索姓名、账号');
    await expect(page.locator('.member-list-search .admin-search')).toHaveCSS('height', '34px');
    const trigger = page.getByRole('button', { name: '搜索成员', exact: true });
    await expect(trigger).toHaveCSS('border-top-width', '0px');
    await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await trigger.focus();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveCSS('outline-width', '2px');
    await page.keyboard.press('Tab');
    await expect(search).toBeFocused();
    await search.fill('00021');
    await search.press('Enter');
    await expect(page.locator('.member-active-filters')).toContainText('00021');
    await page.getByLabel('选择甲同学').check();
    await page.getByText('批量调整培训状态', { exact: true }).click();
    const modal = page.locator('.roster-batch .ant-modal');
    await expect(modal.locator('.ant-select')).toHaveCSS('height', '44px');
    await modal.locator('.ant-select').click();
    await expect(page.locator('.ant-select-dropdown:visible')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: '取消' }).click();
    await page.getByRole('button', { name: '生成账号', exact: true }).click();
    await page.locator('#entry-0-0').fill('暂存');
    for (const [width, height] of [
        [390, 780],
        [780, 540],
        [991, 720],
        [992, 720],
        [1024, 768],
        [1280, 720],
        [1440, 900],
        [1920, 1080],
    ]) {
        await page.setViewportSize({ width, height });
        await page.locator('[data-act=back]').first().click();
        const dialog = page.locator('.ant-modal[role=dialog]');
        await expect(dialog).toBeVisible();
        await expect
            .poll(async () => {
                const rect = await dialog.boundingBox();
                return rect
                    ? Math.max(
                          Math.abs(rect.x + rect.width / 2 - width / 2),
                          Math.abs(rect.y + rect.height / 2 - height / 2),
                      )
                    : Infinity;
            })
            .toBeLessThanOrEqual(1);
        await dialog.getByText('取消').click();
        await expect(page.locator('#entry-0-0')).toHaveValue('暂存');
        expect(
            await page.locator('main[data-page-width]').evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1);
    }
});

test('录入样式、训练营年份、预检失败保留名单和同一请求重试', async ({ page }) => {
    await openForm(page, '?scope=camp');
    const first = page.locator('#entry-0-0');
    await expect(first).toHaveCSS('height', '36px');
    await first.hover();
    await expect(first).toHaveCSS('border-top-color', 'rgb(169, 180, 198)');
    await first.focus();
    await expect(first).toHaveCSS('border-top-color', 'rgb(132, 150, 177)');
    const check = page.locator('[data-act=check]');
    await check.click();
    const year = page.getByRole('combobox', { name: '所属训练营年份' });
    await expect(year).toHaveAttribute('aria-invalid', 'true');
    await year.click();
    await page.getByRole('option', { name: '2026 年' }).click();
    await first.fill('名单成员');
    await check.click();
    await expect(page.locator('#entry-0-1')).toHaveCSS('border-top-color', 'rgb(180, 36, 45)');
    await enterRows(page, '名单成员	00021	学校	2026	专业');
    let count = 0;
    await page.route('**/member-account-imports/preview', (route) => {
        expect(route.request().postDataJSON().camp_year).toBe(2026);
        if (!count++) return route.fulfill({ status: 503, json: {} });
        return route.fulfill({
            json: { valid: true, preview_id: 'demo', can_confirm: true, items: [{ row_number: 1, issues: [] }] },
        });
    });
    const keys: string[] = [];
    await page.route('**/member-account-imports/confirm', (route) => {
        keys.push(route.request().postDataJSON().idempotency_key);
        if (keys.length === 1) return route.fulfill({ status: 503, json: {} });
        return route.fulfill({ json: { items: [{ row_number: 1, username: '00021' }] } });
    });
    await check.click();
    await expect(page.locator('#enroll-status')).toContainText('暂不可用');
    await expect(first).toHaveValue('名单成员');
    await check.click();
    await page.locator('[data-act=confirm]').click();
    await expect(page.locator('[data-act=edit]')).toBeDisabled();
    await page.getByText('重试核对结果').click();
    await expect(page.locator('.receipt')).toContainText('00021');
    expect(keys[0]).toBeTruthy();
    expect(keys).toEqual([keys[0], keys[0]]);
});

test('F02 成员多身份与两类名单共用标准控件，页码切换不保留上页勾选', async ({ page }) => {
    const items = Array.from({ length: 21 }, (_, index) => ({
        account_id: 'm' + index,
        username: String(1234500 + index).padStart(10, '0'),
        name: '成员' + index,
        roles: index === 0 ? ['student', 'ta', 'department_officer'] : ['student'],
        association_status: 'in_association',
        training_status: 'active',
        camp_participations: [{ camp_year: 2026, status: 'in_training' }],
        school: '深圳大学',
        major: '电子信息',
        department: '硬件部',
        grade: '2025级',
    }));
    await page.route('**/api/auth/members?*', (r) =>
        r.fulfill({ json: { items, next_offset: null, matched_count: items.length } }),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/people/members');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const first = page.locator('.member-grid tbody tr').first();
    await expect(first).toContainText('0001234500');
    await expect(button('生成账号')).toHaveCSS('height', '40px');
    await expect(button('清空筛选')).toHaveCSS('height', '34px');
    for (const scope of ['深大协会', '卓工训练营']) {
        await button(scope).click();
        const tags = first.locator('.member-role-tags .member-pill');
        await expect(tags).toHaveText(['学员', '助教', '部门干事']);
        for (const tag of await tags.all()) {
            await expect(tag).toHaveCSS('width', '80px');
            await expect(tag).toHaveCSS('height', '24px');
        }
    }
    await expect(first).toContainText('2026 年训练营');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await button('宽屏').click();
    const offsets = await first
        .locator('.member-role-tags .member-pill')
        .evaluateAll((tags) => tags.map((tag) => tag.getBoundingClientRect().x));
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThanOrEqual(1);
    await page.getByRole('checkbox', { name: '选择成员0', exact: true }).check();
    await expect(button('批量调整参训状态')).toHaveCSS('height', '34px');
    await button('下一页').click();
    await expect(first).toContainText('0001234520');
    await expect(page.locator('.member-grid input:checked')).toHaveCount(0);
    await button('深大协会').click();
    await button('生成账号').click();
    await expect(button('导入')).toHaveCSS('height', '34px');
    await expect(page.locator('#entry-0-0')).toHaveCSS('height', '36px');
    await button('返回成员管理').click();
    await expect(first).toContainText('0001234500');
});
