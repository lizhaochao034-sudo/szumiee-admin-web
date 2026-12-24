// 在授权名单上按人去重和按年度匹配，待目录接口提供原生组合筛选后替换读取层。
import type { DirectoryRow } from './AccountCommands';
import { requestAccount } from './accountRequests';

export type MemberScope = 'association' | 'camp';
export type RosterMember = DirectoryRow & {
    account_id: string;
    affiliations?: MemberScope[];
    camp_years?: number[] | null;
    camp_participations?: { camp_year: number; status: string | null; revision?: string }[] | null;
};
export const roles: Record<string, string> = {
    student: '学员',
    lecturer: '讲师',
    ta: '助教',
    department_officer: '部门干事',
    department_head: '部长',
    camp_leader: '组长',
};
export const association: Record<string, string> = { in_association: '在会', withdrawn: '已退会', graduated: '已毕业' };
export const training: Record<string, string> = { active: '正在培训', withdrawn: '退出培训' };
export const participation: Record<string, string> = { in_training: '在训中', ended: '已结束' };
export const labels: Record<string, string> = {
    school: '学校',
    major: '专业',
    grade: '年级',
    department: '部门',
    identity: '身份',
    association_status: '协会状态',
    training_status: '培训状态',
    participation_status: '参训状态',
};
export type Criteria = Record<string, string[]>;

// 只接受接口明确返回的年度，不从普通部门或座位推断参营关系。
export function campYears(row: RosterMember) {
    const years =
        row.camp_years ??
        row.camp_participations?.map((item) => item.camp_year) ??
        row.camp_departments?.map((label) => Number(/^(\d{4})\s*年/.exec(label)?.[1])) ??
        [];
    return [...new Set(years.filter(Number.isInteger))].sort((a, b) => b - a);
}

// 新版明确归属优先，旧接口保留退会与毕业成员。
export function belongs(row: RosterMember, scope: MemberScope) {
    if (row.affiliations) return row.affiliations.includes(scope);
    return scope === 'camp'
        ? campYears(row).length > 0
        : Boolean(row.association_status && row.association_status !== 'non_association');
}

// 筛选年份和参训状态必须由同一次参营满足。
export function matchingYears(row: RosterMember, filters: Criteria) {
    return campYears(row).filter((year) => {
        const status = row.camp_participations?.find((entry) => entry.camp_year === year)?.status;
        return (
            (!filters.department?.length || filters.department.includes(String(year))) &&
            (!filters.participation_status?.length || filters.participation_status.includes(status ?? ''))
        );
    });
}

// 读取指定年度的独立参训状态。
export function campStatus(row: RosterMember, year?: number) {
    const value = row.camp_participations?.find((entry) => entry.camp_year === year)?.status;
    return value ? (participation[value] ?? value) : '—';
}

// 生成筛选值，保留编码以对齐深链接。
export function values(row: RosterMember, key: string, camp: boolean): string[] {
    if (key === 'identity') return row.roles ?? [];
    if (key === 'department') {
        if (camp) return campYears(row).map(String);
        if (row.department?.includes('训练营')) return [];
    }
    const value = row[key as keyof RosterMember];
    return typeof value === 'string' && value ? [value] : [];
}

// 仅取授权摘要，分页不完整时不展示局部统计。
export async function loadRoster(signal: AbortSignal) {
    const all = new Map<string, RosterMember>();
    let offset: number | null = 0;
    while (offset !== null) {
        const page: { items: RosterMember[]; next_offset: number | null; matched_count?: number } =
            await requestAccount('members?limit=100&offset=' + offset, 'GET', undefined, signal);
        if (signal.aborted) throw new DOMException('已取消', 'AbortError');
        for (const row of page.items) all.set(row.account_id, row);
        if (page.next_offset != null && page.next_offset <= offset) throw Error('名单分页异常，请重新读取');
        offset = page.next_offset ?? null;
        if (offset === null && page.matched_count != null && all.size !== page.matched_count)
            throw Error('名单已变化，请重新读取');
    }
    return [...all.values()];
}

// 原培训接口只接受协会培训状态，年度参训写入待契约确认。
export async function changeTraining(ids: string[], target: string) {
    if (!Object.hasOwn(training, target)) throw Error('培训状态无效');
    const response = await requestAccount<{ items: { account_id: string; result: string }[] }>(
        'members/training-status-changes',
        'POST',
        { account_ids: ids, target_status: target },
    );
    const descriptions: Record<string, string> = {
        updated: '已更新',
        unchanged: '无需调整',
        not_found: '查无成员',
        not_student: '无当前学员任期',
    };
    return ids.map((id) => {
        const result = response.items.find((item) => item.account_id === id)?.result ?? '结果待核实';
        return { id, ok: ['updated', 'unchanged'].includes(result), text: descriptions[result] ?? result };
    });
}
