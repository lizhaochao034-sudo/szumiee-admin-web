// 展示可在不同目录打开的正式成员档案。
import { useEffect, useRef, useState } from 'react';
import { Avatar, Alert, Button, Input, Space, Spin } from 'antd';
import { AdminModal as Modal } from '../../shared/AdminModal';
import { AdminSelect as Select } from '../../shared/AdminSelect';
import { usePageLeave } from '../../shared/usePageLeave';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { CalendarOutlined } from '@ant-design/icons';
import { generatePath, Link } from 'react-router';
import { learningStudentPath } from '../../app/navigation';
import type { DirectoryRow } from './AccountCommands';
import { requestAccount } from './accountRequests';
import { useAdminSession } from './session';
import { AccountDetail } from './AccountDetail';
import { MemberSeatSection } from '../seating/MemberSeatSection';
import './member-detail-dialog.css';
import {
    association,
    training,
    participation,
    changeTraining,
    campYears,
    campStatus,
    type MemberScope,
    type RosterMember,
} from './memberRoster';

type Member = DirectoryRow &
    RosterMember & {
        account_id: string;
        department?: string | null;
        avatar_url?: string | null;
        engineer_level?: string | null;
        department_duties?: string[];
        current_course?: string | null;
        camp_years?: number[] | null;
        camp_groups?: { year: number; name: string; is_leader: boolean }[] | null;
        association_status?: 'in_association' | 'withdrawn' | 'graduated' | 'non_association';
    };
type Props = {
    scope?: MemberScope;
    preferredYear?: number;
    accountId: string;
    onClose: () => void;
    startAtReset?: boolean;
    onChanged?: () => void;
    assistant?: { scopeText?: string };
};
const roles: Record<string, string> = {
    student: '学员',
    ta: '助教',
    lecturer: '讲师',
    department_head: '部长',
    department_officer: '部门干事',
    camp_leader: '组长',
};
const editableProfileFields = {
    name: '姓名',
    school: '院校',
    major: '专业',
    grade: '年级',
    student_number: '学号',
} as const;
type EditableProfileField = keyof typeof editableProfileFields;
const editableProfileKeys = Object.keys(editableProfileFields) as EditableProfileField[];

// @param props 成员业务账号 ID、可选助教分工、变更与关闭回调。
// @returns 在当前目录原位打开的成员档案弹窗。
export function MemberDetailDialog(props: Props) {
    return <MemberDetail key={props['accountId']} {...props} />;
}

function MemberDetail({ accountId, onClose, startAtReset, assistant, scope, preferredYear, onChanged }: Props) {
    const { identity } = useAdminSession();
    const hasBusinessAccess = identity.write_capabilities?.['business_admin'] === true;
    const mayEdit = hasBusinessAccess && identity.write_capabilities?.['member_write'] === true;
    const path = 'members/' + encodeURIComponent(accountId);
    const [member, setMember] = useState<Member | null>(null);
    const [error, setError] = useState('');
    const [revision, setRevision] = useState(0);
    const [mode, setMode] = useState<'view' | 'reset' | 'edit'>(startAtReset ? 'reset' : 'view');
    const [draft, setDraft] = useState<Record<EditableProfileField, string>>();
    const [trainingDraft, setTrainingDraft] = useState('');
    const [associationDraft, setAssociationDraft] = useState<Member['association_status']>();
    const [seatActionTarget, setSeatActionTarget] = useState<HTMLSpanElement | null>(null);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState('');
    const editButton = useRef<HTMLButtonElement>(null);
    const previousMode = useRef(mode);
    useEffect(() => {
        if (previousMode.current === 'edit' && mode === 'view' && !saving)
            editButton.current?.focus({ preventScroll: true });
        if (!saving) previousMode.current = mode;
    }, [mode, saving]);

    useEffect(() => {
        if (mode !== 'view') return;
        const controller = new AbortController();
        requestAccount<Member>(path, 'GET', undefined, controller.signal)
            .then((data) => {
                if (!controller.signal.aborted) setMember(data);
            })
            .catch((reason) => {
                if (!controller.signal.aborted) setError(String(reason));
            });
        return () => controller.abort();
    }, [mode, path, revision]);

    function startEdit() {
        if (!member) return;
        setDraft({
            name: member.name ?? '',
            school: member.school ?? '',
            major: member.major ?? '',
            grade: member.grade ?? '',
            student_number: member.student_number ?? '',
        });
        setTrainingDraft(member.training_status ?? '');
        setAssociationDraft(member.association_status);
        setSaveError('');
        setMode('edit');
    }

    async function cancelEdit() {
        if (saving || (dirty && !(await ask('放弃未保存的成员资料修改？')))) return;
        setDraft(undefined);
        setAssociationDraft(undefined);
        setSaveError('');
        setMode('view');
    }

    const changes =
        member && draft
            ? editableProfileKeys.filter(
                  (key) => (!scope || key !== 'student_number') && draft[key].trim() !== (member[key] ?? '').trim(),
              )
            : [];
    const invalidDraft = changes.some((key) => key !== 'student_number' && !draft?.[key].trim());
    const trainingChanged = Boolean(
        scope === 'association' && trainingDraft && trainingDraft !== member?.training_status,
    );
    const associationChanged = Boolean(
        scope !== 'camp' && member && associationDraft && associationDraft !== member.association_status,
    );

    const dirty = mode === 'edit' && Boolean(changes.length || trainingChanged || associationChanged);
    const ask = useAdminConfirm();
    usePageLeave(dirty, saving);
    if (mode === 'reset')
        return (
            <AccountDetail
                kind="members"
                endpoint={'/api/auth/' + path}
                startAtReset
                onClose={onClose}
                onBack={() => setMode(scope && draft ? 'edit' : 'view')}
            />
        );

    async function saveProfile() {
        if (!member || !draft || saving || (!changes.length && !associationChanged && !trainingChanged) || invalidDraft)
            return;
        let profileSaved = false;
        let statusSaved = false;
        setSaving(true);
        setSaveError('');
        try {
            let current = member;
            if (changes.length) {
                const body = Object.fromEntries(changes.map((key) => [key, draft[key].trim() || null]));
                current = await requestAccount<Member>(path, 'PATCH', {
                    ...body,
                    expected_revision: current.revision,
                });
                profileSaved = true;
                setMember(current);
            }
            if (associationChanged && associationDraft) {
                current = await requestAccount<Member>(path + '/association-status', 'PATCH', {
                    status: associationDraft,
                    expected_revision: current.revision,
                });
                statusSaved = true;
                setMember(current);
            }
            if (trainingChanged) {
                const [result] = await changeTraining([accountId], trainingDraft);
                if (!result.ok) throw Error('培训状态未修改，' + result.text);
            }
            setMember(current);
            setDraft(undefined);
            setAssociationDraft(undefined);
            setMode('view');
            onChanged?.();
        } catch (cause) {
            if (profileSaved || statusSaved) onChanged?.();
            const message = cause instanceof Error ? cause.message : '资料保存失败，请重试';
            const done = [profileSaved ? '基础资料' : '', statusSaved ? '协会状态' : ''].filter(Boolean).join('、');
            const prefix = done ? done + '已保存。' : '';
            try {
                const latest = await requestAccount<Member>(path);
                const next = { ...draft };
                for (const key of editableProfileKeys) {
                    if (profileSaved || !changes.includes(key)) next[key] = latest[key] ?? '';
                }
                if (!associationChanged || statusSaved) setAssociationDraft(latest.association_status);
                if (!trainingChanged) setTrainingDraft(latest.training_status ?? '');
                setMember(latest);
                setDraft(next);
                setSaveError(prefix + message + '。已回读最新资料，请核对未保存的修改。');
            } catch {
                setSaveError(prefix + message + '。最新档案读取失败，请重新打开详情核对。');
            }
        } finally {
            setSaving(false);
        }
    }

    const learningPath = generatePath(learningStudentPath, { studentId: encodeURIComponent(accountId) });
    const footer =
        mode === 'edit' ? (
            <Space wrap className={scope ? 'member-edit-actions' : undefined}>
                <Button autoInsertSpace={scope ? false : undefined} disabled={saving} onClick={cancelEdit}>
                    取消
                </Button>
                <Button
                    type="primary"
                    autoInsertSpace={scope ? false : undefined}
                    disabled={saving || (!changes.length && !associationChanged && !trainingChanged) || invalidDraft}
                    loading={saving}
                    onClick={() => void saveProfile()}
                >
                    {scope ? '保存' : '保存资料'}
                </Button>
            </Space>
        ) : (
            member && (
                <Space wrap>
                    {scope !== 'association' && hasBusinessAccess && (
                        <span className="member-profile-seat-action" ref={setSeatActionTarget} />
                    )}
                    {mayEdit && (
                        <Button
                            ref={editButton}
                            type="primary"
                            disabled={!member.revision || saving}
                            onClick={startEdit}
                        >
                            编辑资料
                        </Button>
                    )}
                    {(!assistant || member['roles']?.includes('student')) && (
                        <Link to={learningPath} className="member-profile-learning" onClick={onClose}>
                            <CalendarOutlined aria-hidden="true" /> 查看学习详情
                        </Link>
                    )}
                </Space>
            )
        );

    return (
        <Modal
            open
            centered
            width={800}
            title="成员详情"
            rootClassName={scope ? 'member-profile-modal directory-profile' : 'member-profile-modal'}
            mask={{ closable: false }}
            closable={!saving}
            keyboard={!saving}
            onCancel={mode === 'edit' ? cancelEdit : onClose}
            footer={footer || null}
        >
            {error ? (
                <Alert
                    type="error"
                    showIcon
                    title="无法读取账号详情"
                    description={error}
                    action={
                        <Button
                            onClick={() => {
                                setError('');
                                setRevision((value) => value + 1);
                            }}
                        >
                            重试
                        </Button>
                    }
                />
            ) : member ? (
                <>
                    <Profile
                        scope={scope}
                        preferredYear={preferredYear}
                        trainingDraft={trainingDraft}
                        setTrainingDraft={setTrainingDraft}
                        canReset={identity.write_capabilities?.password_reset_member === true}
                        draft={draft}
                        saving={saving}
                        update={(key, value) => draft && setDraft({ ...draft, [key]: value })}
                        member={member}
                        assistant={assistant}
                        mayEdit={mayEdit}
                        mode={mode}
                        associationDraft={associationDraft}
                        onAssociationChange={setAssociationDraft}
                        seatActionTarget={seatActionTarget}
                        onReset={() => setMode('reset')}
                        onClose={onClose}
                    />
                    {invalidDraft && (
                        <Alert
                            type="warning"
                            title={scope ? '已修改的字段不能为空。' : '除学号外，已修改的字段不能为空。'}
                        />
                    )}
                    {saveError && <Alert type="error" showIcon title={saveError} />}
                </>
            ) : (
                <Spin />
            )}
        </Modal>
    );
}

function Profile({
    scope,
    preferredYear,
    trainingDraft,
    setTrainingDraft,
    canReset,
    draft,
    saving,
    update,
    member,
    assistant,
    mayEdit,
    mode,
    associationDraft,
    onAssociationChange,
    seatActionTarget,
    onReset,
    onClose,
}: {
    scope?: MemberScope;
    preferredYear?: number;
    trainingDraft: string;
    setTrainingDraft: (value: string) => void;
    canReset: boolean;
    draft?: Record<EditableProfileField, string>;
    saving: boolean;
    update: (key: EditableProfileField, value: string) => void;
    member: Member;
    assistant?: Props['assistant'];
    mayEdit: boolean;
    mode: 'view' | 'reset' | 'edit';
    associationDraft?: Member['association_status'];
    onAssociationChange: (value: Member['association_status']) => void;
    seatActionTarget: HTMLSpanElement | null;
    onReset: () => void;
    onClose: () => void;
}) {
    const activeRoles = member['roles'] ?? [];
    const departmentRoles = activeRoles.filter((role) => role === 'department_head' || role === 'department_officer');
    const originalTraining = member['training_status'];
    const status =
        originalTraining === 'active' ? '正在培训' : originalTraining === 'withdrawn' ? '退出培训' : originalTraining;
    function field(key: EditableProfileField) {
        if (!draft) return member[key];
        return (
            <Input
                aria-label={scope && key === 'school' ? '学校' : editableProfileFields[key]}
                value={draft[key]}
                disabled={saving}
                onChange={(event) => update(key, event.target.value)}
            />
        );
    }
    const camp = scope === 'camp';
    const years = campYears(member);
    const [seatYear, setSeatYear] = useState(preferredYear);
    const year = seatYear && years.includes(seatYear) ? seatYear : years[0];
    const memberFields: [string, React.ReactNode][] = [
        ['学校', field('school')],
        ['专业', field('major')],
        ['年级', field('grade')],
        [
            '部门',
            camp
                ? years.map((y) => y + ' 年训练营').join('、')
                : member.department?.includes('训练营')
                  ? ''
                  : member.department,
        ],
        ['身份', activeRoles.map((role) => roles[role] ?? role).join('、')],
    ];
    if (!camp)
        memberFields.push([
            '协会状态',
            draft ? (
                <Select
                    aria-label="协会状态"
                    disabled={saving}
                    virtual={false}
                    value={associationDraft === 'non_association' ? undefined : associationDraft}
                    placeholder="请选择"
                    options={Object.entries(association).map(([value, label]) => ({ value, label }))}
                    onChange={(value) => onAssociationChange(value as Member['association_status'])}
                />
            ) : (
                association[member.association_status ?? '']
            ),
        ]);
    const annualStatus = member.camp_participations?.find((row) => row.camp_year === year)?.status;
    memberFields.push(
        [
            camp ? '参训状态' : '培训状态',
            draft ? (
                <Select
                    aria-label={camp ? '参训状态' : '培训状态'}
                    disabled={saving || camp}
                    value={(camp ? annualStatus : trainingDraft) || undefined}
                    placeholder={camp ? '年度参训接口待接入' : '请选择'}
                    options={Object.entries(camp ? participation : training).map(([value, label]) => ({
                        value,
                        label,
                    }))}
                    onChange={setTrainingDraft}
                />
            ) : camp ? (
                campStatus(member, year)
            ) : (
                status
            ),
        ],
        ['当前课程', member.current_course],
        ['工程师等级', member.engineer_level],
    );
    const fields: [string, React.ReactNode][] = scope
        ? memberFields
        : [
              ['学校', field('school')],
              ['专业', field('major')],
              ['所属部门', member.department],
              ['年级', field('grade')],
              ['部门身份', departmentRoles.map((role) => roles[role]).join('、')],
              ['兼任', [...(member.department_duties ?? []), assistant?.scopeText].filter(Boolean).join('、')],
              ['培训状态', status],
              ['当前课程', member.current_course],
              ['学号', field('student_number')],
              ['工程师等级', member.engineer_level],
          ];

    return (
        <div
            className="member-profile"
            role={draft ? 'region' : undefined}
            aria-label={draft ? '编辑成员资料' : undefined}
        >
            <header className="member-profile-hero">
                <Avatar size={60} src={member['avatar_url'] || undefined}>
                    {member['name'].slice(-2)}
                </Avatar>
                <div>
                    <h3>{field('name')}</h3>
                    <p>账号　{member['username'] || '暂无记录'}</p>
                    {!scope && activeRoles.length > 0 && (
                        <ul aria-label="当前身份">
                            {activeRoles.map((role) => (
                                <li key={role}>{roles[role] || role}</li>
                            ))}
                        </ul>
                    )}
                </div>
                {!scope && (
                    <div className="member-profile-hero-status">
                        <span>协会状态</span>
                        {mode === 'edit' && mayEdit ? (
                            <Select
                                aria-label="协会状态"
                                disabled={saving}
                                virtual={false}
                                value={associationDraft}
                                placeholder="请选择"
                                options={Object.entries(associationNames).map(([value, label]) => ({ value, label }))}
                                onChange={onAssociationChange}
                            />
                        ) : (
                            <strong>{associationNames[member.association_status || ''] || '暂无记录'}</strong>
                        )}
                    </div>
                )}
            </header>
            {(!scope || (draft && canReset)) && (
                <section className="member-profile-password" aria-label="密码管理">
                    <p>密码</p>
                    <span aria-hidden="true">••••••••</span>
                    <Button size="small" disabled={scope ? saving : !!draft} onClick={onReset}>
                        重置密码
                    </Button>
                    <p>确认重置后生成仅显示一次的临时密码。</p>
                </section>
            )}
            <dl className="member-profile-fields">
                {fields.map(([label, value]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value || '暂无记录'}</dd>
                    </div>
                ))}
            </dl>
            {scope !== 'association' && (
                <MemberSeatSection
                    directoryCamp={camp}
                    selectedYear={year}
                    onSelectYear={setSeatYear}
                    memberId={member.account_id}
                    name={member.name}
                    username={member.username}
                    onViewSeat={onClose}
                    actionTarget={seatActionTarget}
                    editing={!!draft}
                />
            )}
            <section className="member-profile-training" aria-label="培训经历">
                <h4>培训经历</h4>
                {member.camp_years?.length ? (
                    [...member.camp_years]
                        .sort((a, b) => b - a)
                        .map((year) => (
                            <p key={year}>
                                {year} 年卓工训练营　
                                {member.camp_groups
                                    ?.filter((group) => group.year === year)
                                    .map((group) => group.name + (group.is_leader ? ' · 组长' : ''))
                                    .join('、')}
                            </p>
                        ))
                ) : (
                    <p>{member.camp_years == null ? '期次数据暂不可用' : scope ? '暂无记录' : '暂无参营记录'}</p>
                )}
            </section>

            {!scope && (assistant || activeRoles.includes('ta')) && (
                <section className="member-profile-learners">
                    <h4>负责学员</h4>
                    <p>负责学员名单暂未接入。</p>
                </section>
            )}
        </div>
    );
}

const associationNames: Record<string, string> = {
    in_association: '在会',
    withdrawn: '已退会',
    graduated: '已毕业',
    non_association: '非协会成员',
};
