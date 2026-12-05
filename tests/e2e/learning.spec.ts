/** 借助逐用例隔离的模拟 API，验证草稿、发布冲突、目录和详情加载及章节任务修读要求。 */

import { expect, test, type Page, type Route } from '@playwright/test'

const routesUrl = '/learning/routes'
const routeName = '回归学习路线'
const courseName = '回归课程'
const initialStamp = '2026-01-01T00:00:00Z'
const savedStamp = '2026-01-02T00:00:00Z'
const rosterRevision = 'recipients-1'
const course = { course_id: 'course-1', name: courseName, status: 'active', chapter_count: 2 }
const routePath = '/api/auth/learning/routes/route-1'
const secondRoute = {
  route_id: 'route-2', name: '回归进阶路线', period: '2026-2027', description: '第二条路线独有的详情说明',
  status: 'draft', updated_at: initialStamp, stages: [{ stage_id: 'stage-2', level: '中阶', courses: [] }],
}
const thirdRoute = { ...secondRoute, route_id: 'route-3', name: '回归备选路线', stages: [] }
const firstRouteKey = 'GET ' + routePath
const secondRouteKey = 'GET /api/auth/learning/routes/route-2'
const thirdRouteKey = 'GET /api/auth/learning/routes/route-3'
const draftKey = 'PUT ' + routePath + '/draft'
const publishKey = 'POST ' + routePath + '/publish'
const routesKey = 'GET /api/auth/learning/routes'
const coursesKey = 'GET /api/auth/learning/courses'
const detailKey = coursesKey + '/course-1'

type MockHandler = (request: Route) => Promise<void>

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
  const requests: string[] = []
  const writes: { key: string; payload: unknown }[] = []
  const unexpected: string[] = []
  const pageErrors: string[] = []
  let draft = {
    route_id: 'route-1', name: routeName, period: '2026-2027', description: '',
    status: 'draft', updated_at: initialStamp,
    stages: [{ stage_id: 'stage-1', level: '初阶', courses: [{ course_id: course.course_id, prerequisite_id: null }] }],
  }

  page.on('pageerror', (error) => pageErrors.push(error.message))
  // 在测试用例覆写响应前记录实际写入，以便断言失败请求。
  await page.context().route('**/api/**', async (interception) => {
    const request = interception.request()
    const key = request.method() + ' ' + new URL(request.url()).pathname
    requests.push(key)
    if (request.method() !== 'GET') writes.push({ key, payload: request.postDataJSON() })
    if (overrides[key]) return overrides[key](interception)

    switch (key) {
      case 'GET /api/auth/me':
        return interception.fulfill({ json: { id: 'qa', name: '测试管理员', role: 'admin' } })
      case 'GET /api/auth/learning/capabilities':
        return interception.fulfill({ json: { can_write_routes: true } })
      // 目录只返回摘要，视图需从详情接口读取阶段与课程。
      case routesKey: {
        const routes = additionalRoutes ? [draft, secondRoute, thirdRoute] : [draft]
        const items = routes.map(({ route_id, name, period, status, updated_at }) => ({ route_id, name, period, status, updated_at }))
        return interception.fulfill({ json: { items, next_offset: null } })
      }
      case secondRouteKey:
        return interception.fulfill({ json: secondRoute })
      case thirdRouteKey:
        return interception.fulfill({ json: thirdRoute })
      case firstRouteKey:
        return interception.fulfill({ json: draft })
      case coursesKey:
        return interception.fulfill({ json: { items: [course], next_offset: null } })
      case detailKey:
        return interception.fulfill({ json: courseDetail })
      case detailKey + '/assignments':
        return interception.fulfill({ json: { items: [], can_write: false } })
      case firstRouteKey + '/recipients':
      case secondRouteKey + '/recipients':
      case thirdRouteKey + '/recipients':
        return interception.fulfill({ json: { revision: rosterRevision, published_at: null, students: [] } })
      // 模拟服务端清理名称首尾空格并返回新时间戳，供用例验证保存后的回读。
      case draftKey: {
        const input: Pick<typeof draft, 'name' | 'description' | 'period' | 'stages'> = request.postDataJSON()
        draft = { ...draft, name: input.name.trim(), description: input.description, period: input.period,
          stages: input.stages, updated_at: savedStamp }
        return interception.fulfill({ json: draft })
      }
      default:
        unexpected.push(key)
        return interception.fulfill({ status: 501, json: { detail: '未配置模拟接口：' + key } })
    }
  })

  return { requests, writes, unexpected, pageErrors }
}

const courseDetail = {
  ...course,
  materials: [],
  chapters: [
    { chapter_id: 'chapter-1', name: '回归章节一', no: '1', tasks: [] },
    { chapter_id: 'chapter-2', name: '回归章节二', no: '2', tasks: [] },
  ],
}

/**
 * 在学习路线页通过真实编辑入口修改路线名称。
 * 关闭路线信息弹窗后，调用方可继续检查草稿状态、提交或导航。
 *
 * @param page 已打开学习路线视图的页面。
 * @param name 要保留在当前编辑器内的名称，此步骤不发送写入请求。
 */
async function renameDraft(page: Page, name: string) {
  await page.getByRole('button', { name: '编辑路线', exact: true }).click()
  await page.getByRole('button', { name: /更多/ }).click()
  await page.getByRole('menuitem', { name: '路线信息' }).click()
  const dialog = page.getByRole('dialog', { name: '路线信息' })
  await dialog.getByPlaceholder('例如：初阶学习路线').fill(name)
  await dialog.getByRole('button', { name: /完\s*成/ }).click()
  await expect(page.getByText('草稿有未保存修改')).toBeVisible()
}

// 验证保存请求携带原版本，刷新后列表读回已保存的草稿。
test('保存草稿提交初始版本，刷新后读回已保存草稿', async ({ page }) => {
  const api = await mockLearningApi(page, {
    [publishKey]: (interception) => interception.fulfill({ json: {
      revision: rosterRevision, published_at: '2026-01-03T00:00:00Z', published_updated_at: savedStamp, students: [],
    } }),
  })
  await page.goto(routesUrl)
  const publish = page.getByRole('button', { name: '发布', exact: true })
  await expect(publish).toBeEnabled()
  const inputName = '  已保存的回归路线  '
  const savedName = inputName.trim()
  await renameDraft(page, inputName)
  await expect(publish).toBeDisabled()
  await page.getByRole('button', { name: '保存草稿', exact: true }).click()
  await expect(page.getByText('路线草稿已保存。')).toBeVisible()
  await expect(page.getByText('草稿有未保存修改')).toHaveCount(0)
  const savedRoute = page.getByRole('button', { name: savedName, exact: true })
  await expect(savedRoute).toHaveAttribute('title', savedName)
  expect(api.writes).toEqual([{ key: draftKey, payload: {
    name: inputName, period: '2026-2027', description: '', expected_updated_at: initialStamp,
    stages: [{ stage_id: 'stage-1', level: '初阶', courses: [{ course_id: course.course_id, prerequisite_id: null }] }],
  } }])
  await expect(publish).toBeEnabled()
  await page.reload()
  await expect(page.getByRole('button', { name: '已保存的回归路线', exact: true })).toBeVisible()
  expect(api.writes).toHaveLength(1)
  expect(api.unexpected).toEqual([])
  expect(api.pageErrors).toEqual([])
})

test('发布收到 409 时提示冲突并保持未发布', async ({ page }) => {
  const api = await mockLearningApi(page, {
    // 模拟服务端拒绝过期发布版本，供页面展示冲突提示。
    [publishKey]: (interception) => interception.fulfill({ status: 409, json: {} }),
  })
  await page.goto(routesUrl)
  const publish = page.getByRole('button', { name: '发布', exact: true })
  await expect(publish).toBeEnabled()
  await publish.click()
  const dialog = page.getByRole('dialog', { name: '发布学习路线' })
  await expect(dialog.getByText('当前已保存名单包含 0 人。', { exact: false })).toBeVisible()
  expect(api.writes).toEqual([])
  await dialog.getByRole('button', { name: '确认发布', exact: true }).click()
  await expect(page.getByText('路线或名单已被更新，请重新读取后核对。')).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: '重新发布', exact: true })).toHaveCount(0)
  await expect(page.getByText('学习路线已发布。')).toHaveCount(0)
  expect(api.writes).toEqual([{ key: publishKey, payload: {
    expected_updated_at: initialStamp, expected_revision: rosterRevision,
  } }])
  expect(api.unexpected).toEqual([])
  expect(api.pageErrors).toEqual([])
})

test('未保存离开可取消，也可放弃草稿并导航', async ({ page }) => {
  const api = await mockLearningApi(page)
  await page.goto(routesUrl)
  const unsavedName = '临时修改的回归路线'
  await renameDraft(page, unsavedName)
  const workspaceTabs = page.getByRole('navigation', { name: '学习路径视图' })
  const courseTab = workspaceTabs.getByRole('button', { name: '课程库', exact: true })
  const dialog = page.getByRole('dialog', { name: '离开路线编辑？' })

  await courseTab.click()
  await expect(dialog.getByText('当前路线有未保存的修改。')).toBeVisible()
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/learning\/routes$/)
  await expect(page.getByRole('button', { name: unsavedName, exact: true })).toBeVisible()
  await expect(page.getByText('草稿有未保存修改')).toBeVisible()

  await courseTab.click()
  await dialog.getByRole('button', { name: '放弃并离开' }).click()
  await expect(page).toHaveURL(/view=courses/)
  await expect(page.getByRole('button', { name: courseName, exact: true })).toBeVisible()
  await workspaceTabs.getByRole('button', { name: '路线管理', exact: true }).click()
  await expect(page.getByRole('button', { name: routeName, exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: unsavedName, exact: true })).toHaveCount(0)
  expect(api.writes).toEqual([])
  expect(api.unexpected).toEqual([])
  expect(api.pageErrors).toEqual([])
})

test('课程详情失败后可独立重试，目录与路线引用不会重复请求', async ({ page }) => {
  const routeList = Promise.withResolvers<void>()
  let detailUnavailable = true
  const api = await mockLearningApi(page, {
    // 暂停路线目录响应，验证课程详情仍可独立加载。
    [routesKey]: async (interception) => {
      await routeList.promise
      await interception.fulfill({ status: 503, json: {} })
    },
    // 按当前开关返回故障或正常详情，覆盖独立重试。
    [detailKey]: (interception) => detailUnavailable
      ? interception.fulfill({ status: 503, json: {} })
      : interception.fulfill({ json: courseDetail }),
  })

  await page.goto(routesUrl + '?view=courses')
  const row = page.getByRole('row').filter({ hasText: courseName })
  try {
    await expect(row.getByRole('cell', { name: '2', exact: true })).toBeVisible()
    await expect(page.getByText('正在加载路线引用…')).toBeVisible()
    expect(api.requests).not.toContain(detailKey)
  } finally {
    routeList.resolve()
  }
  await expect(page.getByRole('button', { name: '重试路线引用' })).toBeVisible()
  await row.getByRole('button', { name: courseName, exact: true }).click()
  const retry = page.getByRole('button', { name: '重试课程详情' })
  await expect(retry).toBeVisible()
  const beforeRetry = api.requests.filter((key) => [detailKey, routesKey, coursesKey].includes(key))
  expect(beforeRetry).toContain(detailKey)
  detailUnavailable = false
  await retry.click()
  await expect(page.getByRole('heading', { name: '课程大作业' })).toBeVisible()
  await expect(retry).toBeHidden()
  expect(api.requests.filter((key) => [detailKey, routesKey, coursesKey].includes(key))).toEqual([...beforeRetry, detailKey])
  expect(api.writes).toEqual([])
  expect(api.unexpected).toEqual([])
  expect(api.pageErrors).toEqual([])
})


test('路线目录展示所有摘要，只读取选中路线的详情', async ({ page }) => {
  const api = await mockLearningApi(page, {}, true)
  // 直链选择第二条，第一条也不应因位于列表首位而被预加载。
  await page.goto(routesUrl + '?route=' + secondRoute.route_id)
  const routes = page.getByRole('navigation', { name: '具体学习路线' })
  const first = routes.getByRole('button', { name: routeName, exact: true })
  const second = routes.getByRole('button', { name: secondRoute.name, exact: true })
  await expect(first).toBeVisible()
  await expect(routes.getByRole('button', { name: thirdRoute.name, exact: true })).toBeVisible()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '编辑路线', exact: true })).toBeEnabled()
  expect(api.requests.filter((key) => [firstRouteKey, secondRouteKey, thirdRouteKey].includes(key))).toEqual([secondRouteKey])

  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: courseName, exact: true })).toBeVisible()
  expect(api.requests.filter((key) => [firstRouteKey, secondRouteKey, thirdRouteKey].includes(key)))
    .toEqual([secondRouteKey, firstRouteKey])
  expect(api.writes).toEqual([])
  expect(api.unexpected).toEqual([])
  expect(api.pageErrors).toEqual([])
})

test('路线详情失败可独立重试，路线目录和课程目录不重载', async ({ page }) => {
  let unavailable = true
  const api = await mockLearningApi(page, {
    // 先模拟详情不可用，重试时仍从同一路径返回第二条路线。
    [secondRouteKey]: (interception) => unavailable
      ? interception.fulfill({ status: 503, json: {} })
      : interception.fulfill({ json: secondRoute }),
  }, true)
  await page.goto(routesUrl)
  await expect(page.getByRole('button', { name: courseName, exact: true })).toBeVisible()
  const routes = page.getByRole('navigation', { name: '具体学习路线' })
  const second = routes.getByRole('button', { name: secondRoute.name, exact: true })
  await second.click()
  const retry = page.getByRole('alert').getByRole('button', { name: /^重\s*试$/ })
  await expect(retry).toBeVisible()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(routes.getByRole('button', { name: thirdRoute.name, exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: '编辑路线', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: courseName, exact: true })).toHaveCount(0)

  const keys = [routesKey, coursesKey, firstRouteKey, secondRouteKey, thirdRouteKey]
  const beforeRetry = api.requests.filter((key) => keys.includes(key))
  expect(beforeRetry).toContain(routesKey)
  expect(beforeRetry).toContain(coursesKey)
  unavailable = false
  await retry.click()
  await expect(page.getByRole('button', { name: '编辑路线', exact: true })).toBeEnabled()
  await expect(retry).toBeHidden()
  expect(api.requests.filter((key) => keys.includes(key))).toEqual([...beforeRetry, secondRouteKey])
  expect(api.writes).toEqual([])
  expect(api.unexpected).toEqual([])
  expect(api.pageErrors).toEqual([])
})

test('快速切换后，迟到的旧详情不会覆盖选中路线', async ({ page }) => {
  const releaseFirst = Promise.withResolvers<void>()
  // 仅让这条请求忽略网络层取消，确保切换后旧响应仍会被前端读到。
  await page.addInitScript((path) => {
    const nativeFetch = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      if (typeof input !== 'string' || new URL(input, location.href).pathname !== path) return nativeFetch(input, init)
      const response = await nativeFetch(input, { ...init, signal: null })
      const readJson = response.json.bind(response)
      response.json = async () => {
        const detail = await readJson()
        // 等待旧数据解析后的渲染机会，再让测试核对当前视图。
        requestAnimationFrame(() => requestAnimationFrame(() => {
          document.documentElement.dataset.oldRouteResponse = 'read'
        }))
        return detail
      }
      return response
    }
  }, routePath)
  const api = await mockLearningApi(page, {
    // 延后第一条路线的详情响应，模拟切换选中项后的迟到结果。
    [firstRouteKey]: async (interception) => {
      await releaseFirst.promise
      await interception.fulfill({ json: {
        ...secondRoute, route_id: 'route-1', name: routeName, description: '迟到的第一条路线详情',
      } })
    },
  }, true)
  const tabs = page.getByRole('navigation', { name: '具体学习路线' })
  const second = tabs.getByRole('button', { name: secondRoute.name, exact: true })
  const edit = page.getByRole('button', { name: '编辑路线', exact: true })
  try {
    await page.goto(routesUrl)
    await expect.poll(() => api.requests).toContain(firstRouteKey)
    await expect(page.getByText('正在加载路线详情…')).toBeVisible()
    await second.click()
    await expect(second).toHaveAttribute('aria-pressed', 'true')
    await expect(edit).toBeEnabled()
  } finally {
    releaseFirst.resolve()
  }

  await expect(page.locator('html')).toHaveAttribute('data-old-route-response', 'read')
  await expect(page).toHaveURL(/route=route-2/)
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(edit).toBeEnabled()
  await page.getByRole('button', { name: /更多/ }).click()
  await page.getByRole('menuitem', { name: '路线信息' }).click()
  const info = page.getByRole('dialog', { name: '路线信息' })
  await expect(info.getByText(secondRoute.description)).toBeVisible()
  await expect(info.getByText('迟到的第一条路线详情')).toHaveCount(0)
  expect(api.writes).toEqual([])
  expect(api.unexpected).toEqual([])
  expect(api.pageErrors).toEqual([])
})

test('共享章节任务新建默认必修，两条旧任务可分别补设必修和选修', async ({ page }) => {
  type TaskFields = { name: string; description: string; estimated_minutes: number; counts_toward_progress: boolean }
  type Requirement = 'required' | 'optional'
  type TaskFixture = TaskFields & { task_id: string; no: string; revision: string; requirement: Requirement | null }
  const fields = { description: '', estimated_minutes: 30, counts_toward_progress: false }
  const tasks: TaskFixture[] = [
    { ...fields, task_id: 'old-1', name: '旧任务一', no: '1', revision: 'rev-1', requirement: null },
    { ...fields, task_id: 'old-2', name: '旧任务二', no: '2', revision: 'rev-2', requirement: null, counts_toward_progress: true },
  ]
  const tasksPath = detailKey.slice(4) + '/chapters/chapter-1/tasks'
  const createKey = 'POST ' + tasksPath
  const firstKey = 'PUT ' + tasksPath + '/old-1'
  const secondKey = 'PUT ' + tasksPath + '/old-2'

  /**
   * 模拟服务端更新任务，保留省略的修读要求并生成新版本。
   *
   * @param index 章节中待更新的任务索引。
   * @returns 当前任务的模拟请求处理函数。
   */
  function editTask(index: number): MockHandler {
    return (interception) => {
      const { expected_revision, requirement, ...input }: TaskFields & {
        expected_revision: string; requirement?: Requirement
      } = interception.request().postDataJSON()
      const current = tasks[index]
      if (expected_revision !== current.revision) return interception.fulfill({ status: 409, json: {} })
      tasks[index] = { ...current, ...input, requirement: requirement === undefined ? current.requirement : requirement,
        revision: current.revision + '-saved' }
      return interception.fulfill({ status: 204 })
    }
  }

  const api = await mockLearningApi(page, {
    'GET /api/auth/learning/capabilities': (interception) => interception.fulfill({ json: { can_write_tasks: true } }),
    [detailKey]: (interception) => interception.fulfill({ json: {
      ...courseDetail, chapters: [{ ...courseDetail.chapters[0], tasks }, courseDetail.chapters[1]],
    } }),
    [createKey]: (interception) => {
      const input: TaskFields & { task_id: string; requirement: Requirement } = interception.request().postDataJSON()
      tasks.push({ ...input, no: '3', revision: 'rev-3' })
      return interception.fulfill({ status: 204 })
    },
    [firstKey]: editTask(0),
    [secondKey]: editTask(1),
  })
  await page.goto(routesUrl + '?view=courses')
  await page.getByRole('row').filter({ hasText: courseName }).getByRole('button', { name: courseName, exact: true }).click()
  await page.getByRole('button', { name: /回归章节一/ }).click()
  const panel = page.getByRole('region', { name: /本章任务/ })
  const first = panel.getByRole('listitem').filter({ hasText: '旧任务一' })
  const second = panel.getByRole('listitem').filter({ hasText: '旧任务二' })
  const create = page.getByRole('dialog', { name: '新增任务' })
  const edit = page.getByRole('dialog', { name: '修改任务' })
  await expect(first.getByText('修读要求：未设置')).toBeVisible()
  await expect(second.getByText('修读要求：未设置')).toBeVisible()

  await panel.getByRole('button', { name: '新增任务' }).click()
  await expect(create.getByRole('radio', { name: '必修' })).toBeChecked()
  await expect(create.getByRole('checkbox', { name: '计入学习进度' })).not.toBeChecked()
  await create.getByRole('textbox', { name: '任务名称' }).fill('回归新任务')
  await create.getByRole('button', { name: '保存', exact: true }).click()
  const created = panel.getByRole('listitem').filter({ hasText: '回归新任务' })
  await expect(created.getByText('修读要求：必修')).toBeVisible()
  await expect(created.getByText('不计入学习进度')).toBeVisible()

  // 只修改具体要求，验证未补选时请求省略 requirement。
  await first.getByRole('button', { name: '修改', exact: true }).click()
  await expect(edit.getByRole('radiogroup', { name: '修读要求（未设置）' })).toBeVisible()
  await expect(edit.getByRole('radio', { name: '必修' })).not.toBeChecked()
  await expect(edit.getByRole('radio', { name: '选修' })).not.toBeChecked()
  await edit.getByRole('textbox', { name: '具体要求' }).fill('仅更新描述')
  await edit.getByRole('button', { name: '保存', exact: true }).click()
  await expect(first.getByText('仅更新描述')).toBeVisible()
  await expect(first.getByText('修读要求：未设置')).toBeVisible()

  await first.getByRole('button', { name: '修改', exact: true }).click()
  await edit.getByRole('radio', { name: '必修' }).check()
  await edit.getByRole('button', { name: '保存', exact: true }).click()
  await expect(first.getByText('修读要求：必修')).toBeVisible()
  await expect(first.getByText('不计入学习进度')).toBeVisible()
  await expect(second.getByText('修读要求：未设置')).toBeVisible()

  await second.getByRole('button', { name: '修改', exact: true }).click()
  await expect(edit.getByRole('radiogroup', { name: '修读要求（未设置）' })).toBeVisible()
  await edit.getByRole('radio', { name: '选修' }).check()
  await edit.getByRole('button', { name: '保存', exact: true }).click()
  await expect(second.getByText('修读要求：选修')).toBeVisible()
  await expect(second.getByText('计入学习进度', { exact: true })).toBeVisible()
  await expect(first.getByText('修读要求：必修')).toBeVisible()

  // 再次点击已选值仍保持选中，且没有用于清空的第三个选项。
  await second.getByRole('button', { name: '修改', exact: true }).click()
  const requirements = edit.getByRole('radiogroup', { name: '修读要求', exact: true })
  await expect(requirements.getByRole('radio')).toHaveCount(2)
  const optional = requirements.getByRole('radio', { name: '选修' })
  await expect(optional).toBeChecked()
  await optional.click()
  await expect(optional).toBeChecked()

  expect(api.writes).toEqual([
    { key: createKey, payload: { ...fields, name: '回归新任务', task_id: expect.stringMatching(/^[0-9a-f-]{36}$/), requirement: 'required' } },
    { key: firstKey, payload: { ...fields, name: '旧任务一', description: '仅更新描述', expected_revision: 'rev-1' } },
    { key: firstKey, payload: { ...fields, name: '旧任务一', description: '仅更新描述', expected_revision: 'rev-1-saved', requirement: 'required' } },
    { key: secondKey, payload: { ...fields, name: '旧任务二', counts_toward_progress: true, expected_revision: 'rev-2', requirement: 'optional' } },
  ])
  expect(api.unexpected).toEqual([])
  expect(api.pageErrors).toEqual([])
})
