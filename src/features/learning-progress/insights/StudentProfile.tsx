// 正式学员详情只使用当前账号已获授权的数据，与原型样例的交互和数据分离。
import { ArrowLeftOutlined, StarFilled } from '@ant-design/icons';
import { Avatar, Button, Empty } from 'antd';
import { LearningActionContext } from './learningActions';
import { useContext, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AdminModal } from '../../../shared/AdminModal';
import LearningPageHeader from '../../../shared/LearningPageHeader';
import { displayLearningTime, trainingLabels, type StudentDetail, type EarnedBadge } from '../model';
import { optionLabel } from '../roster/filters';
import StudentProgressActions from '../StudentProgressActions';
import { useReleasedStats } from '../useReleasedStats';
import { LearningTag, ProgressLine } from './Elements';
import { newestEvents, profileScope, type ProfileScope } from './profileModel';
import { StudyRecords } from './StudyRecords';
import './insights.css';
import './profile.css';

function PersonalInfo({ student, scope }: { student: StudentDetail; scope: ProfileScope }) {
    const counts = scope.overall;
    const rate = counts?.count ? Math.round((counts.done * 100) / counts.count) : null;
    const teams = [...new Set(student.campDepartments ?? [])];
    const role = student.identities?.map((id) => optionLabel('identity', id)).join('、');
    const route = student.route ? student.route + (student.routePublished === false ? '（未发布）' : '') : '未分配路线';
    return (
        <section className="li-card li-person" aria-label="学员资料">
            <div className="li-profile-name">
                <Avatar size={52} src={student.avatarUrl}>
                    {student.name.slice(0, 2)}
                </Avatar>
                <div>
                    <div className="li-person-status">
                        <h2>{student.name}</h2>
                        <LearningTag label={student.training ? trainingLabels[student.training] : '培训状态未记录'} />
                        {scope.evidence?.qualification && <span>{scope.evidence.qualification}</span>}
                        {student.engineerLevel && (
                            <span className="admin-label-value">
                                <span>当前等级</span>
                                <span>{student.engineerLevel}</span>
                            </span>
                        )}
                    </div>
                    <p>
                        <span>{student.account || '暂无账号'}</span>
                        <span>{student.school || '未填写学校'}</span>
                        <span>{student.grade || '未填写年级'}</span>
                        <span>{student.department || '未填写部门'}</span>
                        <span>{role || '未记录身份'}</span>
                    </p>
                    {!!teams.length && (
                        <p>
                            <span>训练营部门</span>
                            <span>{teams.join('、')}</span>
                        </p>
                    )}
                </div>
            </div>
            <div className="li-student-route">
                <div>
                    <span>当前路线</span>
                    <strong>{route}</strong>
                    <span
                        className={
                            student.stage === '初阶'
                                ? 'li-first'
                                : student.stage === '中阶'
                                  ? 'li-second'
                                  : 'li-neutral'
                        }
                    >
                        <span className="admin-label-value">
                            <span>当前阶段</span>
                            <span>{student.stage || '—'}</span>
                        </span>
                    </span>
                </div>
                <div>
                    <span>路线进度</span>
                    <ProgressLine label="当前路线进度" value={rate} />
                    <b title={counts ? undefined : '未分配、退出或有课程版本及完成状态待核对'}>
                        已结课 {counts ? counts.done + '/' + counts.count + ' 门（' + rate + '%）' : '—'}
                    </b>
                </div>
            </div>
        </section>
    );
}

function Activity({ student, scope }: { student: StudentDetail; scope: ProfileScope }) {
    const records = newestEvents(student.events);
    return (
        <section className="li-card li-activity">
            <h2>最近学习动态</h2>
            <div className="li-events" role="region" aria-label="最近学习动态" tabIndex={0}>
                {!records.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无学习动态" />}
                {records.map((event) => (
                    <article key={event.id}>
                        {event.label}
                        <small>
                            <time>{displayLearningTime(event.at)}</time>
                            {scope.evidence?.events?.has(event.id) ? (
                                <span className="admin-related-fields">
                                    <span>{scope.evidence.events.get(event.id)?.role}</span>
                                    <span>{scope.evidence.events.get(event.id)?.name}</span>
                                </span>
                            ) : (
                                <span>{event.actor || '操作人未记录'}</span>
                            )}
                        </small>
                    </article>
                ))}
            </div>
        </section>
    );
}

function BadgeArt({ badge, large = false }: { badge: EarnedBadge; large?: boolean }) {
    return (
        <Avatar
            size={large ? 72 : 48}
            className="li-badge-art"
            shape="circle"
            src={badge.imageUrl}
            icon={<StarFilled />}
        />
    );
}

function Awards({ badges }: { badges: EarnedBadge[] }) {
    const [current, setCurrent] = useState<EarnedBadge>();
    return (
        <section className="li-card li-awards" aria-label="已获徽章" tabIndex={0}>
            <h2>
                已获徽章 <small>{badges.length} 枚</small>
            </h2>
            {!badges.length ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂未获得徽章" />
            ) : (
                <div>
                    {badges.map((badge) => (
                        <button
                            type="button"
                            key={badge.id}
                            aria-label={badge.name}
                            onClick={() => setCurrent(badge)}
                            title={badge.name + ' · ' + displayLearningTime(badge.earnedAt)}
                        >
                            <BadgeArt badge={badge} />
                            <span>{badge.name}</span>
                        </button>
                    ))}
                </div>
            )}
            {current && (
                <AdminModal
                    open
                    title="徽章详情"
                    width={520}
                    onCancel={() => setCurrent(undefined)}
                    footer={<Button onClick={() => setCurrent(undefined)}>关闭</Button>}
                >
                    <div className="li-badge-detail">
                        <BadgeArt large badge={current} />
                        <h3>{current.name}</h3>
                        <p className="admin-related-fields">
                            <span>颁发时间</span>
                            <span>{displayLearningTime(current.earnedAt)}</span>
                        </p>
                        <p>{current.description || '暂无徽章说明'}</p>
                    </div>
                </AdminModal>
            )}
        </section>
    );
}

// 详情重读会失效当前发布统计。通过日期和身份不会从结课百分比推导。
export function StudentProfile({ initial, path }: { initial: StudentDetail; path: string }) {
    const [params] = useSearchParams();
    const [student, setStudent] = useState(initial);
    const [revision, retry] = useState(0);
    const enabled = !!student.routeId && student.routePublished === true;
    const stats = useReleasedStats(student.routeId ?? '', '', enabled, revision);
    const { facts } = useContext(LearningActionContext);
    const scope = useMemo(() => profileScope(student, stats?.data?.courses ?? [], facts), [stats, student, facts]);
    return (
        <section className="li-page li-detail">
            <LearningPageHeader
                title="学员学习详情"
                eyebrow="STUDENT PROFILE"
                className="li-heading"
                actionsClassName="admin-controls li-profile-actions"
                actions={
                    <>
                        <Link className="li-back" data-admin-back="" to={{ pathname: path, search: params.toString() }}>
                            <ArrowLeftOutlined aria-hidden />
                            {params.get('view') === 'group' ? '返回群体学习进度' : '返回学习情况'}
                        </Link>
                        <StudentProgressActions
                            loading={enabled && !stats}
                            scope={scope}
                            student={student}
                            onChange={(value) => {
                                setStudent(value);
                                retry((x) => x + 1);
                            }}
                        />
                    </>
                }
            />
            <div className="li-profile">
                <div className="li-profile-left">
                    <PersonalInfo student={student} scope={scope} />
                    <StudyRecords
                        scope={scope}
                        loading={enabled && !stats}
                        error={stats?.error}
                        retry={() => retry((x) => x + 1)}
                    />
                </div>
                <div className="li-profile-right">
                    <Activity student={student} scope={scope} />
                    <Awards badges={student.badges} />
                </div>
            </div>
        </section>
    );
}
