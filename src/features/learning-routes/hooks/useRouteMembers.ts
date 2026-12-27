// 按账号标识合并候选和成员目录。名单并发标记、来源路线和各成员的待变更意图分别维护。
import { useEffect, useRef, useState } from 'react';
import { loadRoster, roles, type RosterMember } from '../../auth/memberRoster';
import { requestAccount } from '../../auth/accountRequests';
import {
    sharedRoutePublication,
    MAX_ROUTE_RECIPIENTS,
    type SharedRouteRecipients,
    type SharedStudentAssignment,
} from '../../learning-data/sharedRoutePublication';
import { useLocalDraft } from '../../../shared/AdminDraftScope';

export type Member = SharedStudentAssignment & { record?: RosterMember };
export type Change = '转入' | '移出';
type Entry = { target: Change; from: string | null };
type RosterData = { base: SharedRouteRecipients; all: Member[] };
export type Reader = {
    routeId: string;
    routeName: string;
    canWrite: boolean;
    onClose: () => void;
    onRead: (value: SharedRouteRecipients, notice?: string) => void;
};

export const memberFields = { school: '学校', major: '专业', grade: '年级', department: '部门', identity: '身份' };
export type Field = keyof typeof memberFields;

// 一人可同时属于协会和训练营，分组不改变其在当前路线的唯一归属。
export function memberValues(row: Member, key: Field, camp: boolean) {
    const record = row.record;
    if (key === 'identity') {
        const identities = row.identities?.length ? row.identities : (record?.roles ?? []);
        return [...new Set(identities.map((value) => roles[value] ?? (value === 'mgmt' ? '管理成员' : value)))];
    }
    if (key === 'department' && camp)
        return row.camp_departments?.length ? row.camp_departments : (record?.camp_departments ?? []);
    const value = key === 'major' ? record?.major : (row[key] ?? record?.[key]);
    if (key === 'department' && value?.includes('训练营')) return [];
    return value ? [value] : [];
}

async function loadMembers(
    { routeId, routeName, canWrite }: Pick<Reader, 'routeId' | 'routeName' | 'canWrite'>,
    signal: AbortSignal,
): Promise<RosterData> {
    const [base, students, roster] = await Promise.all([
        sharedRoutePublication.getRecipients(routeId, signal),
        canWrite ? sharedRoutePublication.searchStudents('', signal) : Promise.resolve([]),
        loadRoster(signal),
    ]);
    const people = new Map(roster.map((row) => [row.account_id, row]));
    const all = new Map<string, Member>();
    for (const person of students) {
        if (all.has(person.student_id)) throw Error('候选成员重复，请重新读取名单。');
        all.set(person.student_id, { ...person, record: people.get(person.student_id) });
    }
    const assigned = new Set(base.students.map((row) => row.student_id));
    if (
        assigned.size !== base.students.length ||
        students.some((item) => assigned.has(item.student_id) !== (item.route_id === routeId))
    ) {
        throw Error('成员归属已变化，请重新读取名单。');
    }
    for (const current of base.students) {
        const id = current.student_id;
        all.set(id, { ...current, ...all.get(id), route_id: routeId, route_name: routeName, record: people.get(id) });
    }
    return { base, all: [...all.values()] };
}

// 旧成员摘要不返回专业，只为显示中的账号补读必要字段。打开专业筛选时补全候选。
export function useMemberMajors(rows: Member[], enabled: boolean) {
    const [values, setValues] = useState<Map<string, string | null>>(() => new Map());
    const [failed, setFailed] = useState(false);
    const ids = JSON.stringify(
        enabled
            ? rows
                  .filter((row) => row.record && !('major' in row.record) && !values.has(row.student_id))
                  .map((row) => row.student_id)
            : [],
    );
    useEffect(() => {
        const queue = JSON.parse(ids) as string[];
        if (!queue.length) return;
        const controller = new AbortController();
        const next = new Map<string, string | null>();
        let error = false;
        async function read() {
            while (queue.length && !controller.signal.aborted) {
                const id = queue.shift();
                if (!id) return;
                try {
                    const detail = await requestAccount<{ account_id: string; major?: string | null }>(
                        'members/' + encodeURIComponent(id),
                        'GET',
                        undefined,
                        controller.signal,
                    );
                    if (detail.account_id !== id) throw Error();
                    next.set(id, detail.major ?? null);
                } catch {
                    error = true;
                    next.set(id, null);
                }
            }
        }
        void Promise.all(Array.from({ length: Math.min(4, queue.length) }, read)).then(() => {
            if (controller.signal.aborted) return;
            setFailed((current) => current || error);
            setValues((current) => new Map([...current, ...next]));
        });
        return () => controller.abort();
    }, [ids]);
    return {
        values,
        failed,
        loading: ids !== '[]',
        reload: () => {
            setValues(new Map());
            setFailed(false);
        },
    };
}

// 所有筛选和来源只改变可见内容，提交永远由完整原名单和变更集计算。
export function useRouteMembers(props: Reader) {
    const { routeId, canWrite, routeName, onClose, onRead } = props;
    const [state, setState] = useState<RosterData>();
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [reload, setReload] = useState(0);
    const [saving, setSaving] = useState(false);
    const [loading, setLoading] = useState(true);
    const [changes, setChanges] = useState(() => new Map<string, Entry>());
    const lock = useRef(false);
    const [dialog, setDialog] = useState<'exit' | 'save'>();
    const readCallback = useRef(onRead);
    useEffect(() => {
        readCallback.current = onRead;
    }, [onRead]);
    useEffect(() => {
        const ctl = new AbortController();
        void loadMembers({ routeId, routeName, canWrite }, ctl.signal)
            .then((next) => {
                if (ctl.signal.aborted) return;
                setState(next);
                readCallback.current(next.base);
                // 冲突后不把原来的转入决定套用到新的归属关系。
                const current = new Map(next.all.map((row) => [row.student_id, row.route_id]));
                setChanges(
                    (previous) =>
                        new Map(
                            [...previous].filter(([id, entry]) => current.has(id) && current.get(id) === entry.from),
                        ),
                );
                if (reload) setNotice('已重新读取名单。归属已改变的成员需要重新选择。');
            })
            .catch((reason) => {
                if (!ctl.signal.aborted) setError(String(reason instanceof Error ? reason.message : reason));
            })
            .finally(() => {
                if (!ctl.signal.aborted) setLoading(false);
            });
        return () => ctl.abort();
    }, [routeId, canWrite, routeName, reload]);

    const base = state?.base;
    const all = state?.all ?? [];
    const current = new Set(base?.students.map((item) => item.student_id));
    const live = !!base?.published_at;
    const changed = all.filter((item) => changes.has(item.student_id));
    const incoming = changed.filter((row) => !current.has(row.student_id));
    const outgoing = changed.filter((row) => current.has(row.student_id));
    const transfers = incoming.filter((row) => row.route_id !== null);
    const selected = [...[...current].filter((id) => !changes.has(id)), ...incoming.map((row) => row.student_id)];
    const limit = MAX_ROUTE_RECIPIENTS;
    const isDirty = changes.size > 0;
    const blocked = !!error || saving || loading || !base || !canWrite;
    const canSave = isDirty && !blocked && selected.length <= limit && (!transfers.length || live);
    const isLocked = (row: Member) => blocked || !!(row.route_id && row.route_id !== routeId && !live);
    useLocalDraft(isDirty, saving);
    function change(rows: Member[], undo = false) {
        if (blocked) return;
        const next = new Map(changes);
        for (const row of rows) {
            if (undo) next.delete(row.student_id);
            else if (!isLocked(row))
                next.set(row.student_id, { target: current.has(row.student_id) ? '移出' : '转入', from: row.route_id });
        }
        setChanges(next);
        setNotice('');
    }
    async function save() {
        if (lock.current || !base || !canSave || dialog !== 'save') return;
        lock.current = true;
        setSaving(true);
        try {
            const expected = Object.fromEntries(incoming.map((row) => [row.student_id, row.route_id]));
            const result = await sharedRoutePublication.saveRecipients(routeId, selected, base.revision, expected);
            const actual = new Set(result.students.map((row) => row.student_id));
            if (result.students.length !== selected.length || selected.some((id) => !actual.has(id)))
                throw Error('保存后的名单与提交内容不一致，请重新读取核对。');
            setChanges(new Map());
            onRead(result, '已保存适用成员名单，转入 ' + incoming.length + ' 人，移出 ' + outgoing.length + ' 人。');
            onClose();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '名单保存结果待核对。');
            setDialog(undefined);
        } finally {
            lock.current = false;
            setSaving(false);
        }
    }
    return {
        base,
        all,
        current,
        changes,
        changed,
        incoming,
        outgoing,
        transfers,
        selected,
        live,
        dialog,
        setDialog,
        change,
        isLocked,
        canSave,
        save,
        isDirty,
        error,
        notice,
        loading,
        saving,
        limit,
        retry: () => {
            setLoading(true);
            setError('');
            setReload((n) => n + 1);
        },
        back: () => {
            if (!saving) {
                if (isDirty) setDialog('exit');
                else onClose();
            }
        },
    };
}
