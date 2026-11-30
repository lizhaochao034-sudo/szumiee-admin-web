import type { RouteAudience, RouteAudienceOptions, RouteAudiencePreview } from './types'

export const audienceOptions: RouteAudienceOptions = {
  schools: [{ id: 'szu', name: '深圳大学' }, { id: 'gdmu', name: '广东医科大学' }],
  identityGroups: [{ id: 'association', name: '卓工协会成员' }, { id: 'camp', name: '卓工训练营学员' }, { id: 'ta', name: '助教' }],
  students: Array.from({ length: 12 }, (_, index) => ({
    id: 'demo-student-' + (index + 1), name: '示例学员 ' + String(index + 1).padStart(2, '0'),
    account: 'demo-student-' + (index + 1), school_id: index < 8 ? 'szu' : 'gdmu',
    identity_group_ids: index < 8 ? (index % 4 === 0 ? ['association', 'ta'] : ['association']) : ['camp'],
  })),
}

/** 将旧版样例学校标识统一到合并后的选项。 */
export function normalizeDemoAudience(audience: RouteAudience): RouteAudience {
  const school_ids = [...new Set(audience.school_ids.map((id) => id === 'sustech' || id === 'sziit' ? 'gdmu' : id))]
  return { ...audience, school_ids }
}

/** 演示匹配先筛学校和身份，再合并手动指定，最后排除。 */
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
