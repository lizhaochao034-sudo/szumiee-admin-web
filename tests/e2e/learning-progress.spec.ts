/** 用隔离的管理员会话验证学习详情前端闭环。 */
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const base = '/learning/progress'
const learner = base + '/students/demo-learner-01'
const api = '/api/auth/learning/progress/students'

/** 使用与离线预览服务器相同的 meta 声明启用样例。 */
async function enablePreview(page: Page) {
  await page.route('**/learning/progress**', async (route) => {
    if (!route.request().isNavigationRequest()) return route.fallback()
    const response = await route.fetch()
    const html = (await response.text()).replace('<head>', '<head><meta name="learning-prototype-preview" content="true">')
    await route.fulfill({ response, body: html })
  })
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 'qa', name: '测试管理员', role: 'admin' } }))
})

test('名单搜索、版本隔离、学员详情刷新和返回', async ({ page }) => {
  await enablePreview(page)
  await page.goto(base)
  await page.getByRole('textbox', { name: '搜索学员' }).fill('张明远')
  await expect(page.getByRole('link', { name: /^查看详情/ })).toHaveCount(1)
  await page.getByRole('link', { name: '查看详情 张明远' }).click()
  await expect(page.getByRole('heading', { name: '学员学习详情' })).toBeVisible()
  await expect(page).toHaveURL(/prototype-learner-01/)
  await page.reload()
  await expect(page.getByRole('heading', { name: /张明远/ })).toBeVisible()
  await expect(page.getByText('当前学习进度', { exact: true })).toBeVisible()
  await page.getByText('C语言 · v1', { exact: true }).click()
  await expect(page.getByText('第 1 章 · 开发环境与首个程序')).toBeVisible()
  await expect(page.getByText('配置编译器并运行Hello World。')).toBeVisible()
  await page.getByRole('link', { name: '返回学习情况' }).click()
  await expect(page.getByRole('textbox', { name: '搜索学员' })).toHaveValue('张明远')
  await page.goto(learner)
  await page.getByText('C 语言程序设计 · v2', { exact: true }).click()
  await expect(page.getByText('配置 C 语言开发环境')).toBeVisible()
  await page.getByText('C 语言程序设计 · v1', { exact: true }).click()
  await expect(page.getByText('旧版入门练习')).toBeVisible()
  await page.getByRole('button', { name: '学习之星' }).click()
  await expect(page.getByRole('dialog', { name: '学习之星' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
})

test('课程确认仅在当前样例生效，个人导出只包含当前学员', async ({ page }) => {
  await enablePreview(page)
  await page.goto(learner)
  await page.getByRole('button', { name: '老师直接确认' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('checkbox', { name: /v1/ }).first()).toBeDisabled()
  await dialog.getByRole('checkbox', { name: /v2/ }).check()
  await dialog.getByRole('button', { name: '核对确认范围' }).click()
  await expect(dialog.getByRole('button', { name: '提交确认' })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: /保留章节记录及等级/ }).check()
  await dialog.getByRole('button', { name: '提交确认' }).click()
  await expect(page.getByText('已模拟确认', { exact: true })).toBeVisible()
  const confirmedCourse = page.locator('details').filter({ hasText: '已模拟确认' })
  await expect(confirmedCourse.getByText('完成进度 100%', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '个人导出' }).click()
  await dialog.getByRole('button', { name: /^取\s*消$/ }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: '个人导出' }).click()
  const downloadPromise = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '确认导出' }).click()
  const download = await downloadPromise
  const data = JSON.parse(await readFile((await download.path())!, 'utf8'))
  expect(data.demo).toBe(true)
  expect(data.student.id).toBe('demo-learner-01')
  expect(data.student.courses).toHaveLength(4)
  expect(data.exportType).toBe('table')
  await page.reload()
  await expect(page.getByRole('heading', { name: /林晓研/ })).toBeVisible()
  await expect(page.getByText('已模拟确认', { exact: true })).toHaveCount(0)
})

test('窄屏保持阅读顺序并处理空资料与未知学员', async ({ page }) => {
  await enablePreview(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(base + '/students/demo-learner-02')
  await expect(page.getByRole('heading', { name: /周知行/ })).toBeVisible()
  const courses = page.getByText('课程学习记录', { exact: true })
  const activity = page.getByText('最近学习动态', { exact: true })
  expect((await courses.boundingBox())!.y).toBeLessThan((await activity.boundingBox())!.y)
  await expect(page.getByText('暂无课程学习记录')).toBeVisible()
  await expect(page.getByText('暂无学习动态')).toBeVisible()
  await expect(page.getByText('暂未获得徽章')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.goto(base + '/students/unknown')
  await expect(page.getByText('未找到该学员')).toBeVisible()
  await expect(page.getByRole('link', { name: '返回学习情况' })).toBeVisible()
})

const sharedStudent = {
  id: 'shared-student-1', name: '真实接口学员', account: 'shared-1', training: 'active',
  school: '测试大学', grade: null, department: null, routeId: 'shared-route-1', route: '共享路线',
  routePublished: false, stage: '初阶', currentCourse: '共享课程', percent: 33,
  tutor: null, avatarUrl: null, engineerLevel: null,
}

const sharedDetail = {
  ...sharedStudent,
  courses: [{
    id: 'shared-course-1', name: '共享课程', version: null, state: 'learning', total: { done: 2, count: 6 }, required: { done: 2, count: 4 },
    chapters: [
      { id: 'shared-1', name: '已解锁章节', percent: 100, accessible: true,
        tasks: [{ id: 'shared-task-1', name: '共有任务', done: true, requirement: 'required', counts: true }] },
      { id: 'shared-2', name: '锁定章节', percent: null, accessible: false, tasks: [] },
    ],
  }],
  events: [],
  badges: [{ id: 'shared-badge-1', name: '真实徽章', imageUrl: '/badge.png', description: null, earnedAt: null }],
}

test('默认读取分页名单、未发布路线和只读详情', async ({ page }) => {
  await page.route('**' + api + '?offset=0', (route) => route.fulfill({ json: {
    items: [{ id: 'shared-student-2', name: null, account: null, training: null, percent: null, routeId: null }], next_offset: 1,
  } }))
  await page.route('**' + api + '?offset=1', (route) => route.fulfill({ json: { items: [sharedStudent], next_offset: null } }))
  await page.route('**' + api + '/shared-student-1', (route) => route.fulfill({ json: sharedDetail }))
  await page.route('**' + api + '/shared-student-2', (route) => route.fulfill({ json: {
    id: 'shared-student-2', name: null, account: null, training: null, percent: null, courses: [], events: [], badges: [],
  } }))
  await page.route('**/badge.png', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle r="6" cx="8" cy="8"/></svg>' }))
  await page.goto(base + '?learning-prototype-preview=true')
  await expect(page.getByRole('link', { name: /^查看详情/ })).toHaveCount(2)
  await expect(page.getByText('测试大学', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '集体导出' })).toBeDisabled()
  await expect(page.getByText('正式统计暂未开放', { exact: true })).toBeVisible()
  await expect(page.getByText('张明远')).toHaveCount(0)
  await page.getByRole('combobox', { name: '学习路线' }).click()
  await page.getByText('共享路线（未发布）', { exact: true }).click()
  await expect(page.getByRole('link', { name: /^查看详情/ })).toHaveCount(1)
  await page.getByRole('textbox', { name: '搜索学员' }).fill('shared-1')
  await page.getByRole('link', { name: '查看详情 真实接口学员' }).click()
  await expect(page.getByRole('heading', { name: /真实接口学员/ })).toBeVisible()
  await expect(page.getByText('共享路线（未发布）', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '老师直接确认' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '个人导出' })).toBeDisabled()
  await expect(page.getByText('完成进度 33%（2/6）')).toBeVisible()
  await page.getByText('共享课程', { exact: true }).last().click()
  await expect(page.getByText('必修进度 50%（2/4）')).toBeVisible()
  await expect(page.getByText('未解锁', { exact: true })).toBeVisible()
  await expect(page.getByText('共有任务', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '真实徽章' }).locator('img')).toHaveAttribute('src', '/badge.png')
  await page.getByRole('link', { name: '返回学习情况' }).click()
  await expect(page.getByRole('textbox', { name: '搜索学员' })).toHaveValue('shared-1')
  await expect(page).toHaveURL(/route=shared-route-1/)
  await page.goto(base + '/students/shared-student-2')
  await expect(page.getByRole('heading', { name: /未填写姓名/ })).toBeVisible()
  await expect(page.getByText('培训状态未记录')).toBeVisible()
})

test('正式入口处理失败、空名单和未知学员且不回退到演示', async ({ page }) => {
  let status = 503
  await page.route('**' + api + '?offset=0', (route) => route.fulfill({ status, json: { items: [], next_offset: null } }))
  await page.route('**' + api + '/demo-learner-01', (route) => route.fulfill({ status: 404 }))
  await page.goto(base)
  await expect(page.getByText('名单加载失败')).toBeVisible()
  await expect(page.getByText('张明远')).toHaveCount(0)
  status = 200
  await page.getByRole('button', { name: /^重\s*试$/ }).click()
  await expect(page.getByText('没有符合条件的学员')).toBeVisible()
  await expect(page.getByRole('navigation', { name: '演示学员详情' })).toHaveCount(0)
  await page.goto(learner)
  await expect(page.getByText('未找到该学员')).toBeVisible()
  await expect(page.getByText('林晓研')).toHaveCount(0)
})
