import { expect, test, type Page } from '@playwright/test';
const member = {
    account_id: 'a',
    name: '甲',
    username: 'demo',
    school: '广东医科大学',
    major: '自动化',
    grade: '2025',
    department: '组织部',
    roles: ['student'],
    association_status: 'in_association',
    training_status: 'active',
};
const other = {
    ...member,
    account_id: 'b',
    name: '乙',
    username: 'other',
    school: '深圳大学',
    major: '医学',
    grade: '2024',
    department: '宣传部',
    roles: ['lecturer'],
    association_status: 'graduated',
    training_status: 'withdrawn',
};
// 正式名单会读完目录分页后按归属筛选，不能拿局部数据计算候选项和人数。
test.beforeEach(async ({ page }) => {
    await page.route('**/api/auth/**', (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/me')) return route.fulfill({ json: { id: '1', name: '管理员', role: 'admin' } });
        if (url.pathname.endsWith('/overview')) return route.fulfill({ json: { members: 2, schools: 2 } });
        if (url.pathname.endsWith('/members')) {
            expect(url.searchParams.get('limit')).toBe('100');
            const first = url.searchParams.get('offset') === '0';
            return route.fulfill({
                json: { items: [first ? other : member], next_offset: first ? 1 : null, matched_count: 2 },
            });
        }
        return route.fulfill({ status: 404, json: {} });
    });
    await page.goto('/people/members');
    await expect(page.locator('.member-list-count')).toHaveText('筛选结果 2 人');
});
async function filter(page: Page, key: string, value: string) {
    await page.getByRole('button', { name: '筛选' + key }).click();
    await page.getByRole('button', { name: key + '筛选选项' }).click();
    const panel = page.getByRole('group', { name: key + '筛选面板' });
    await panel.getByRole('checkbox', { name: value, exact: true }).check();
    await panel.getByRole('button', { name: '确定' }).click();
    await expect(page.getByRole('group', { name: '当前筛选条件' })).toContainText(key + '：' + value);
}
test('学校、年级、部门从完整名单选择并组合查询', async ({ page }) => {
    const head = page.locator('.member-grid th').nth(3);
    await expect(head).toHaveCSS('text-align', 'center');
    await expect(page.locator('.member-grid tbody tr').first().locator('td').nth(3)).toHaveCSS('text-align', 'center');
    for (const [key, value] of [
        ['学校', member.school],
        ['年级', member.grade],
        ['部门', member.department],
    ])
        await filter(page, key, value);
    await expect(page.locator('.member-list-count')).toHaveText('筛选结果 1 人');
    await expect(page.locator('.member-grid tbody')).toContainText('甲');
    await page.getByLabel('移除年级：2025').click();
    await expect(page.getByLabel('当前筛选条件')).not.toContainText('年级');
    await page.getByRole('button', { name: '清空筛选' }).click();
    await expect(page.getByLabel('当前筛选条件')).toHaveCount(0);
    await expect(page.locator('.member-list-count')).toHaveText('筛选结果 2 人');
});
test('成员目录可叠加筛选并逐项移除条件', async ({ page }) => {
    for (const [key, v] of [
        ['身份', '学员'],
        ['协会状态', '已毕业'],
        ['培训状态', '正在培训'],
    ])
        await filter(page, key, v);
    const group = page.getByRole('group', { name: '当前筛选条件' });
    await expect(page.locator('.member-list-count')).toHaveText('筛选结果 0 人');
    await group.getByLabel('移除协会状态：已毕业').click();
    await expect(group).not.toContainText('协会状态');
    await expect(group).toContainText('身份：学员');
    await expect(group).toContainText('培训状态：正在培训');
    await expect(page.locator('.member-list-count')).toHaveText('筛选结果 1 人');
    await page.getByRole('button', { name: '筛选专业' }).click();
    await page.getByRole('button', { name: '专业筛选选项' }).click();
    const search = page.getByLabel('搜索专业');
    await search.fill('自动');
    await page.getByRole('checkbox', { name: '自动化' }).check();
    await search.fill('医学');
    await page.getByRole('checkbox', { name: '医学' }).check();
    await search.fill('自动');
    await expect(page.getByRole('checkbox', { name: '自动化' })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '专业筛选选项' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '筛选专业' })).toBeFocused();
    await expect(group).not.toContainText('专业');
});
