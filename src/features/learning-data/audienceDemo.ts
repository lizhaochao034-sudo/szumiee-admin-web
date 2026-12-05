/**
 * @fileoverview 提供本地演示的学校、身份和学员样例，以及受众筛选预览。
 *
 * 学员名单按固定规则生成：前 8 名属于深圳大学并加入卓工协会，其中每 4 名额外担任助教，
 * 其余 4 名属于广东医科大学并加入训练营。本地演示仓库读取旧记录时先经
 * normalizeDemoAudience 迁移已废弃的学校标识。
 */

import type { RouteAudience, RouteAudienceOptions, RouteAudiencePreview } from './types'

/**
 * 本地演示的学校、身份和学员选项。
 *
 * 学员 ID 与账号同名（demo-student-序号），受众条件与预览结果都以该 ID 记录。
 */
export const audienceOptions: RouteAudienceOptions = {
  schools: [{ id: 'szu', name: '深圳大学' }, { id: 'gdmu', name: '广东医科大学' }],
  identityGroups: [{ id: 'association', name: '卓工协会成员' }, { id: 'camp', name: '卓工训练营学员' }, { id: 'ta', name: '助教' }],
  students: Array.from({ length: 12 }, (_, index) => ({
    id: 'demo-student-' + (index + 1), name: '示例学员 ' + String(index + 1).padStart(2, '0'),
    account: 'demo-student-' + (index + 1), school_id: index < 8 ? 'szu' : 'gdmu',
    identity_group_ids: index < 8 ? (index % 4 === 0 ? ['association', 'ta'] : ['association']) : ['camp'],
  })),
}

/**
 * 合并旧版学校标识并去重。
 *
 * 早期演示数据中的 sustech 与 sziit 现已并入广东医科大学，因此读取时统一映射为 gdmu；
 * 其他筛选条件原样保留，避免迁移过程中丢失受众设置。
 *
 * @param audience 旧版或当前的演示受众条件。
 * @returns 保留其他筛选条件的受众设置。
 */
export function normalizeDemoAudience(audience: RouteAudience): RouteAudience {
  const school_ids = [...new Set(audience.school_ids.map((id) => id === 'sustech' || id === 'sziit' ? 'gdmu' : id))]
  return { ...audience, school_ids }
}

/**
 * 按学校与身份筛选样例学员，再加入手动指定项；排除优先。
 *
 * 学校与身份需同时命中，手动加入的学员不受这两个条件限制；先合并再加入排除，
 * 因此同一学员既被加入又被排除时不进入名单，只记入 excludedStudentIds。
 *
 * @param audience 演示受众条件，省略时返回空名单。
 * @returns 实际匹配的学员 ID，以及手动指定但又被排除的 ID。
 */
export function matchAudience(audience?: RouteAudience): RouteAudiencePreview {
  if (!audience) return { matchedStudentIds: [], excludedStudentIds: [] }
  const selected = audienceOptions.students.filter((student) =>
    (audience.school_ids.includes(student.school_id) && student.identity_group_ids.some((id) => audience.identity_group_ids.includes(id))) ||
    audience.included_student_ids.includes(student.id))
  return {
    matchedStudentIds: selected.filter(({ id }) => !audience.excluded_student_ids.includes(id)).map(({ id }) => id),
    excludedStudentIds: audience.included_student_ids.filter((id) => audience.excluded_student_ids.includes(id)),
  }
}
