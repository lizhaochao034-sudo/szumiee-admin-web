// 保留接口的正式构建只提供规则举例。测试不能绕过权限、伪造配置或发起开户。
import { test, expect, type Page } from './isolatedTest';

async function visit(page: Page, business: boolean) {
    await page.route('**/api/auth/me', (route) =>
        route.fulfill({
            json: {
                id: 'codes-test',
                name: '编码检查',
                role: business ? 'super_admin' : 'admin',
                write_capabilities: { business_admin: business },
            },
        }),
    );
    await page.goto('/people/codes');
}
test('账号编码一级菜单、直达、刷新与无权限状态', async ({ page }) => {
    await visit(page, true);
    const nav = page.getByLabel('主导航');
    const title = page.getByRole('heading', { name: '账号编码管理', level: 1 });
    await expect(title).toBeVisible();
    await page.reload();
    await expect(title).toBeVisible();
    await expect(nav.locator('.ant-menu-item-selected')).toHaveText('账号编码管理');
    const names = await nav.locator(':scope > li').allTextContents();
    const i = names.indexOf('账号编码管理');
    expect(names.slice(i - 1, i + 2)).toEqual(['座位表管理', '账号编码管理', '资料管理']);
    await visit(page, false);
    await expect(page.getByText('无权访问账号编码管理')).toBeVisible();
    await expect(nav.getByText('账号编码管理')).toHaveCount(0);
    await expect(title).toHaveCount(0);
});

test('待接入时不写本机配置、不虚报关联人数，学校与专业切换后重置查询', async ({ page }) => {
    await visit(page, true);
    await expect(page.getByText(/编码配置接口待接入/)).toBeVisible();
    await expect(page.getByRole('columnheader', { name: '关联成员' })).toBeVisible();
    await expect(page.getByRole('cell', { name: /^\d+ 人$/ })).toHaveCount(0);
    await page.getByLabel('搜索学校名称、编码').fill('测试');
    await page.getByRole('button', { name: '专业编码', exact: true }).click();
    await expect(page.getByLabel('搜索专业名称、编码')).toHaveValue('');
    await page.getByRole('button', { name: '新增专业' }).click();
    const dialog = page.getByRole('dialog', { name: '新增专业' });
    await dialog.getByLabel('专业名称').fill('测试专业');
    await dialog.getByLabel('专业编码').fill('00');
    await expect(dialog.getByRole('button', { name: '确定' })).toBeDisabled();
    await dialog.getByRole('button', { name: '取消' }).click();
    await page.getByRole('button', { name: '继续编辑' }).click();
    await expect(dialog.getByLabel('专业编码')).toHaveValue('00');
    await dialog.getByRole('button', { name: '取消' }).click();
    await page.getByRole('button', { name: '放弃修改' }).click();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('codes')))).toEqual([]);
});

test('四段示例与十位预览、自补零、复制与序号边界', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await visit(page, true);
    await expect(page.locator('.admin-rule strong')).toHaveText(['23', '000', '00', '001']);
    await expect(page.getByText('2300000001')).toHaveCount(0);
    const copy = page.getByRole('button', { name: '复制完整账号' });
    await expect(copy).toHaveCount(0);
    await page.getByRole('button', { name: '账号预览' }).click();
    const preview = page.getByRole('dialog', { name: '账号预览' });
    const seq = preview.getByLabel('学生序号', { exact: true });
    for (const raw of ['1', '001', '999']) {
        const suffix = raw.padStart(3, '0');
        await seq.fill(raw);
        await seq.blur();
        await expect(seq).toHaveValue(suffix);
        await copy.click();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('2300000' + suffix);
    }
    for (const raw of ['000', '1000', 'a', '']) {
        await seq.fill(raw);
        await expect(preview.getByRole('alert')).toBeVisible();
        await expect(copy).toBeDisabled();
    }
    await preview.getByRole('button', { name: '关闭' }).last().click();
    await expect(preview).toBeHidden();
});
