import { useEffect, useState } from 'react'
import type { LearningRepository, RouteAudience, RouteAudienceOptions, RouteAudiencePreview } from '../learning-data/types'

export type Result<T> = { value: T; error?: never } | { value?: never; error: string }

/** 计算样例适用范围，忽略已被新选择取代的请求。 */
export function useAudiencePreview(repo: LearningRepository, audience?: RouteAudience, enabled = true) {
  const [result, setResult] = useState<{ repo: LearningRepository; audience?: RouteAudience; data: Result<RouteAudiencePreview> }>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    void repo.previewAudience(audience).then(
      (value) => { if (active) setResult({ repo, audience, data: { value } }) },
      () => { if (active) setResult({ repo, audience, data: { error: '无法计算适用学员，请关闭后重试。' } }) },
    )
    return () => { active = false }
  }, [repo, audience, enabled])
  return result?.repo === repo && result.audience === audience ? result.data : undefined
}

/** 将学员 ID 解析为可核对的姓名。 */
export function studentNames(ids: string[], options?: RouteAudienceOptions) {
  return ids.map((id) => options?.students.find((student) => student.id === id)?.name ?? id).join('、') || '暂无'
}
