/**
 * @fileoverview 封装共享课程大作业及附件的 HTTP 接口。
 *
 * 对应后端 app/learning/assignments.py，统一使用同源会话：列表为 GET
 * /api/auth/learning/courses/{courseId}/assignments，新增为 POST 同一路径，
 * 更新为 PUT /api/auth/learning/courses/{courseId}/assignments/{assignmentId}，写请求体为 multipart 表单。
 */

/** 大作业附件元数据；download_url 由服务端返回，渲染前仍需校验是否同源。 */
export type AssignmentFile = { file_id: string; original_name: string; size_bytes: number; download_url: string }

/** 一条课程大作业；revision 用于更新时做并发校验。 */
export type Assignment = {
  assignment_id: string
  course_id: string
  name: string
  description: string | null
  revision: string
  requirement_pdf: AssignmentFile | null
  attachments: AssignmentFile[]
}

/** 作业列表及当前账号的写权限，写权限以服务端返回的 can_write 为准。 */
export type AssignmentList = { items: Assignment[]; can_write: boolean }

/** 保存作业的表单内容；requirement 留空表示沿用已存的要求 PDF，removedIds 只在更新时使用。 */
type SaveInput = { name: string; description: string; requirement?: File; attachments: File[]; removedIds: string[] }

/** 上传限制：单文件 10 MiB，配套资料最多 5 份，选择文件与保存前的提示共用这一组值。 */
export const assignmentFileLimits = { bytes: 10 * 1024 * 1024, attachments: 5 } as const

/**
 * 构造指定课程的共享大作业请求路径。
 * @param courseId 需要编码的共享课程 ID。
 * @returns 大作业集合接口路径。
 */
function assignmentPath(courseId: string) {
  return '/api/auth/learning/courses/' + encodeURIComponent(courseId) + '/assignments'
}

/**
 * 带 HTTP 状态的请求错误，供界面区分可重试与必须刷新列表的场景。
 *
 * status 为 0 表示请求未收到响应，此时保存结果未知。
 */
export class AssignmentRequestError extends Error {
  readonly status: number

  /**
   * 创建包含可展示文案及 HTTP 状态的请求错误。
   * @param message 给管理员看的提示。
   * @param status HTTP 状态码，0 表示未收到响应。
   */
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/**
 * 解析错误响应并选取读取或写入场景对应的提示。
 *
 * 仅 400、413、422、503 会优先展示服务端 detail，其余状态使用固定文案，避免把内部错误直接透给管理员。
 *
 * @param response 失败的 HTTP 响应。
 * @param action 触发错误的操作。
 * @throws 含 HTTP 状态及界面提示的 AssignmentRequestError。
 */
async function fail(response: Response, action: 'read' | 'write') {
  const body = await response.json().catch(() => null) as { detail?: unknown } | null
  const details = typeof body?.detail === 'string' ? body.detail.trim() : ''
  const messages: Record<number, string> = {
    401: '登录已失效，请重新登录。',
    403: action === 'read' ? '当前账号无权查看课程大作业。' : '当前账号无权编辑课程大作业。',
    404: '课程大作业或接口暂不可用，请刷新后重试。',
    409: '作业已被更新，请关闭窗口并刷新列表后重新编辑。',
    413: '上传文件过大，请调整后重试。',
    422: '请检查作业内容和上传文件。',
  }
  const fallback = action === 'read' ? '课程大作业加载失败，请重试。' : '保存失败，请检查后重试。'
  throw new AssignmentRequestError(details && [400, 413, 422, 503].includes(response.status) ? details : messages[response.status] || fallback, response.status)
}

/**
 * 读取课程作业列表、附件元数据及当前账号的写权限。
 *
 * 响应缺少 items 数组或 can_write 布尔值视为结构错误，避免界面拿到半成品数据。
 *
 * @param courseId 共享课程 ID。
 * @param signal 页面切换或刷新时取消请求的信号。
 * @returns 作业列表、附件元数据及写权限。
 * @throws 请求失败或响应列表结构不合法时抛出错误。
 */
export async function readAssignments(courseId: string, signal: AbortSignal): Promise<AssignmentList> {
  // 每次进入课程都重新读取，避免使用已失效的写权限与附件版本号。
  const response = await fetch(assignmentPath(courseId), { credentials: 'same-origin', cache: 'no-store', signal })
  if (!response.ok) await fail(response, 'read')
  const data = await response.json().catch(() => null) as AssignmentList | null
  if (!data || !Array.isArray(data.items) || typeof data.can_write !== 'boolean') throw new Error('课程大作业响应格式错误。')
  return data
}

/**
 * 新增或更新共享课程大作业，未选择新要求 PDF 时保留已存文件。
 *
 * 更新以 current.revision 作为乐观锁并附带待移除的附件 ID；新增走 POST，不发送版本与移除字段。
 * 请求未收到响应时状态码记为 0，提示管理员先刷新核对再决定是否重试。
 *
 * @param courseId 共享课程 ID。
 * @param input 表单文字、新附件及待移除的附件 ID。
 * @param current 更新时使用的原作业，省略时创建新作业。
 * @returns 接口确认写入后完成的 Promise。
 * @throws 请求失败或中断且保存状态不明时抛出 AssignmentRequestError。
 */
export async function saveAssignment(courseId: string, input: SaveInput, current?: Assignment): Promise<void> {
  const body = new FormData()
  body.set('name', input.name)
  body.set('description', input.description)
  if (input.requirement) body.set('requirement_pdf', input.requirement)
  for (const file of input.attachments) body.append('attachments', file)
  // 更新携带读取时的版本与待移除 ID，新增不发送这两个字段。
  if (current) {
    body.set('revision', current.revision)
    for (const id of input.removedIds) body.append('remove_attachment_ids', id)
  }
  const path = assignmentPath(courseId) + (current ? '/' + encodeURIComponent(current.assignment_id) : '')
  const response = await fetch(path, { method: current ? 'PUT' : 'POST', credentials: 'same-origin', body }).catch(() => {
    throw new AssignmentRequestError('无法确认作业是否已保存，请关闭窗口并刷新列表核对。', 0)
  })
  if (!response.ok) await fail(response, 'write')
}
