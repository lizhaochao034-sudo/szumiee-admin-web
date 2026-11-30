export type Task = { task_id: string; name: string; description: string; estimated_minutes: number; counts_toward_progress: boolean; no: number; displayNo?: string; revision?: string }
export type Chapter = { chapter_id: string; name: string; no: number; displayNo?: string; tasks: Task[]; description?: string; references?: Array<{ name: string; url: string }>; resource_ids?: string[] }
export type CourseContent = { name: string; description: string; chapters: Chapter[]; level?: string; cohort_ids?: string[]; material_notes?: string; web_url?: string; disk_url?: string; resource_ids?: string[]; materials?: Array<{ name: string; url: string | null }> }
export type CourseVersion = { version: number; content: CourseContent }
export type CourseRecord = { course_id: string; draft: CourseContent | null; versions: CourseVersion[]; status?: 'active' | 'disabled'; databaseContent?: CourseContent; databaseStatus?: string }
export type CourseRef = { course_id: string; version: number; prerequisite_id: string | null }
export const STAGE_LEVELS = ['初阶', '中阶', '高阶'] as const
export type StageLevel = typeof STAGE_LEVELS[number]
export type Stage = { stage_id: string; level: StageLevel; courses: CourseRef[] }
export type RouteContent = { name: string; period: string; description: string; stages: Stage[]; audience?: RouteAudience }
export type RouteRecord = { route_id: string; draft: RouteContent | null; published: RouteContent | null; updated_at?: string; databaseStatus?: string }
export type LearningSnapshot = { courses: CourseRecord[]; routes: RouteRecord[] }

export type LearningResource = { resource_id: string; name: string; file_name: string; directory: string; sample_text: string }

export type RouteAudience = { school_ids: string[]; identity_group_ids: string[]; included_student_ids: string[]; excluded_student_ids: string[] }
export type RouteAudienceOptions = {
  schools: Array<{ id: string; name: string }>
  identityGroups: Array<{ id: string; name: string }>
  students: Array<{ id: string; name: string; account: string; school_id: string; identity_group_ids: string[] }>
}
export type RouteAudiencePreview = { matchedStudentIds: string[]; excludedStudentIds: string[] }

/** 学习工作区的数据访问契约。界面不依赖本地存储或 HTTP 的具体实现。 */
export interface LearningRepository {
  load(): Promise<LearningSnapshot>
  saveCourse(id: string, content: CourseContent, mode: 'draft' | 'version'): Promise<void>
  listResourceOptions(): Promise<LearningResource[]>
  loadAudienceOptions(): Promise<RouteAudienceOptions>
  previewAudience(audience?: RouteAudience): Promise<RouteAudiencePreview>
  setCourseDisabled(id: string, disabled: boolean): Promise<void>
  deleteCourse(id: string): Promise<void>
  saveRoute(id: string, content: RouteContent, mode: 'draft' | 'publish'): Promise<void>
  deleteRoute(id: string): Promise<void>
}
