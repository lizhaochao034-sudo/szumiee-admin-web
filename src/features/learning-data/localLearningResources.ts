import { useCallback, useSyncExternalStore } from 'react'
import { safeResourceUrl } from '../course-library/courseEditorModel'

export type ResourceLink = { name: string; url: string }
type LocalResources = { note: string; links: ResourceLink[]; selectedUrls: string[] }

export const emptyResources: LocalResources = { note: '', links: [], selectedUrls: [] }
const changeEvent = 'szumiee:local-learning-resources'
const unavailable = Symbol('local storage unavailable')

/** 规范化 HTTP(S) 地址以去除重复链接。 */
export function normalizeResourceUrl(value?: string) {
  const href = safeResourceUrl(value)
  if (!href) return undefined
  const url = new URL(href)
  return url.username || url.password ? undefined : url.href
}

function readRaw(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return unavailable
  }
}

function parseResources(raw: ReturnType<typeof readRaw>): LocalResources | undefined {
  if (raw === null) return emptyResources
  if (raw === unavailable) return undefined
  try {
    const data = JSON.parse(raw) as Partial<LocalResources> | null
    if (typeof data?.note === 'string' && Array.isArray(data.links) && Array.isArray(data.selectedUrls) &&
      data.links.every((link) => typeof link?.name === 'string' && typeof link.url === 'string' && normalizeResourceUrl(link.url) === link.url) &&
      data.selectedUrls.every((url) => typeof url === 'string')) {
      return { note: data.note, links: data.links, selectedUrls: data.selectedUrls }
    }
  } catch {
    // 无法解析时保留原值，避免覆盖异常数据。
  }
  return undefined
}

/** 读取并保存当前管理员、课程和章节范围的浏览器资料。 */
export function useLocalLearningResources(adminId: string, courseId: string, chapterId?: string) {
  const key = 'szumiee.learning.resources.v1:' + JSON.stringify([adminId, courseId, chapterId ?? null])
  const subscribe = useCallback((notify: () => void) => {
    function onStorage(event: StorageEvent) {
      if (event.key === key || event.key === null) notify()
    }
    function onLocalChange(event: Event) {
      if (event instanceof CustomEvent && event.detail === key) notify()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(changeEvent, onLocalChange)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(changeEvent, onLocalChange)
    }
  }, [key])
  const getSnapshot = useCallback(() => readRaw(key), [key])
  const raw = useSyncExternalStore(subscribe, getSnapshot)

  function update(transform: (data: LocalResources) => LocalResources) {
    // 保存时重新读取，保留打开弹窗后已经保存的其他字段。
    const current = parseResources(readRaw(key))
    if (!current) throw new Error('无法读取浏览器中的学习资料，原有内容未被覆盖。')
    const next = transform(current)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      throw new Error('未能保存，请检查浏览器存储权限或剩余空间。')
    }
    window.dispatchEvent(new CustomEvent(changeEvent, { detail: key }))
  }

  return { data: parseResources(raw), update }
}
