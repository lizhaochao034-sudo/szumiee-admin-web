// 仅在浏览器测试中提供工作簿依赖，正式服务不暴露源码。
import { stripTypeScriptTypes } from 'node:module';
import { test, expect } from './isolatedTest';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
    const modules = [
        ['features/auth/memberWorkbook.ts', 'features/auth/memberWorkbook.ts'],
        ['features/course-library/courseWorkbook', 'features/course-library/courseWorkbook.ts'],
        ['shared/crc32', 'shared/crc32.ts'],
        ['shared/packageWorkbook', 'shared/packageWorkbook.ts'],
    ] as const;

    for (const [url, file] of modules) {
        const source = await readFile(new URL('../../src/' + file, import.meta.url), 'utf8');
        const body = stripTypeScriptTypes(source);

        await page.route('**/src/' + url, (route) => route.fulfill({ contentType: 'text/javascript', body }));
    }

    await page.route('**/workbook-test', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>Workbook</title>' }),
    );
    await page.goto('/workbook-test');
});

test('成员名单导出后按五列表头回读并保留账号前导零', async ({ page }) => {
    const expected = [['测试成员', '00001234', '深圳大学', '2026级', '生物医学工程']];
    const download = page.waitForEvent('download');
    await page.evaluate(async (rows) => {
        const { exportMembers } = await import('/src/features/auth/memberWorkbook.ts');
        exportMembers(rows);
    }, expected);
    const bytes = await readFile(await (await download).path());
    const rows = await page.evaluate(async (contents) => {
        const { readMemberWorkbook } = await import('/src/features/auth/memberWorkbook.ts');
        return readMemberWorkbook(new File([new Uint8Array(contents)], 'members.xlsx'));
    }, Array.from(bytes));

    expect(rows).toEqual(expected);
});

test('拒绝缺少账号列的旧版六列模板', async ({ page }) => {
    const bytes = await readFile(new URL('./fixtures/member-import.xlsx', import.meta.url));
    await expect(
        page.evaluate(async (contents) => {
            const { readMemberWorkbook } = await import('/src/features/auth/memberWorkbook.ts');
            return readMemberWorkbook(new File([new Uint8Array(contents)], 'members.xlsx'));
        }, Array.from(bytes)),
    ).rejects.toThrow('表头“账号”缺失');
});
