import type { LearningSnapshot } from './types'

/** 创建初始演示课程与路线，供首次访问体验。 */
export function createLearningDemo(): LearningSnapshot {
  return {
    courses: [{ course_id: 'demo-basics', draft: null, versions: [{ version: 1, content: {
      name: '医学工程基础', level: '初阶', cohort_ids: ['2026-01'], description: '认识医学工程常见学习方向。',
      chapters: [{ chapter_id: 'basics-intro', name: '认识医学工程', no: 1, tasks: [{
        task_id: 'basics-reading', name: '阅读导学', description: '梳理本章的核心术语。', estimated_minutes: 20, counts_toward_progress: true, no: 1,
      }] }],
    } }] }],
    routes: [{ route_id: 'demo-intro', published: null, draft: {
      name: '初阶学习路线', period: '2026-01', description: '完成基础课程后进入专题学习。',
      stages: [{ stage_id: 'demo-stage', level: '初阶', courses: [{ course_id: 'demo-basics', version: 1, prerequisite_id: null }] }],
    } }],
  }
}
