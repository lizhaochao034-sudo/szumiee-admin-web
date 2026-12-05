/**
 * @fileoverview 提供本地学习管理首次打开时使用的课程与路线样例。
 *
 * 仅在浏览器没有本地演示记录时由 localRepository.ts 调用；返回对象会被界面继续编辑，
 * 因此每次调用都重新构造，避免多处共享同一份可变数据。
 */

import type { LearningSnapshot } from './types'

/**
 * 创建包含一门课程及其引用路线的独立演示快照。
 *
 * 课程以版本 1 承载内容且没有草稿，路线处于草稿状态并引用该固定版本；
 * 快照本身不写入浏览器存储，保存任意一项后才生成本地记录。
 *
 * @returns 可由调用方编辑的初始快照。
 */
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
