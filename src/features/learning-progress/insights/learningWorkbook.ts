// 仅写入学习导出授权清单内的字段，学校、账号和结课证据一律作为纯文本。
import { workbookBlob, type SheetCell, type WorkbookSheet } from '../../../shared/workbook';
import type { StudentRosterRow, ProgressCount } from '../model';
import { optionLabel } from '../roster/filters';
import { groupStatuses } from './groupModel';
import type { ExportAudience, ExportData, ExportCourse, ExportMember } from './learningActions';

function percent(count?: ProgressCount) {
    return count?.['count'] ? { fraction: count['done'] / count['count'] } : null;
}
function roles(student: StudentRosterRow) {
    return student['identities']?.map((role) => optionLabel('identity', role)).join('、');
}
function training(student: StudentRosterRow) {
    return student['training'] === 'active' ? '在训' : student['training'] === 'withdrawn' ? '已退出' : '未记录';
}
function totals(courses: ExportCourse[]): SheetCell[] {
    const completed = courses.filter((item) => item['status'] === '已结课').length;
    return [
        completed,
        courses.length,
        courses.some((c) => c['status'] === '待核对') ? null : percent({ done: completed, count: courses.length }),
    ];
}

function courseSheet(members: ExportMember[], personal: boolean): WorkbookSheet {
    const name = personal ? '课程学习记录' : '课程学习明细';
    return {
        name,
        title: name,
        headers: [
            '姓名',
            '账号',
            '归属',
            '课程所属路线',
            '课程阶段',
            '课程名称',
            '课程版本',
            '负责助教',
            '课程状态',
            '必做进度',
            '必做完成率',
            '汇报状态',
            '指定汇报助教',
            '结课方式',
            '经办人',
            '结课时间',
            '通过依据',
        ],
        rows: members.flatMap((member) =>
            member['courses'].map((c) => {
                const student = member['student'];
                const required = c['required'];
                return [
                    student['name'],
                    student['account'],
                    c['history'] ? '历史' : '当前',
                    c['route'],
                    c['stage'],
                    c['name'],
                    c['version'],
                    c['tutor'],
                    c['status'],
                    required?.['count'] ? required['done'] + '/' + required['count'] : null,
                    percent(required),
                    c['report'],
                    c['reviewer'],
                    c['method'],
                    c['operator'],
                    c['finished'],
                    c['evidence'],
                ];
            }),
        ),
    };
}

function personalSheets(member: ExportMember): WorkbookSheet[] {
    const student = member['student'];
    const current = member['courses'].filter((c) => !c['history']);
    const stages = [...new Set(current.map((c) => c['stage']))];
    const summary: WorkbookSheet = {
        name: '学员学习概况',
        title: '个人学习记录',
        summary: [
            ['学员姓名', student['name'], '学员账号', student['account']],
            ['学校', student['school'], '年级', student['grade']],
            ['部门', student['department'], '身份', roles(student)],
            ['当前阶段', student['stage'], '学习路线', student['route']],
            ['培训状态', training(student), '营期与分组', [member['camp'], member['team']].filter(Boolean).join(' · ')],
        ],
        headers: ['课程阶段', '已结课门数', '课程总数', '结课进度'],
        rows: [
            ...stages.map((stage) => [stage, ...totals(current.filter((c) => c['stage'] === stage))]),
            ['路线合计', ...totals(current)],
        ],
    };
    const tasks: WorkbookSheet = {
        name: '章节任务明细',
        title: '章节任务明细',
        headers: [
            '课程名称',
            '章节名称',
            '任务名称',
            '任务性质',
            '实际状态',
            '课程阶段',
            '课程状态',
            '归属',
            '课程所属路线',
            '姓名',
            '账号',
        ],
        rows: member['courses'].flatMap((course) =>
            (course['tasks'] ?? []).map(({ chapter, task }) => [
                course['name'],
                chapter,
                task['name'],
                task['requirement'] === 'required' ? '必做' : task['requirement'] === 'optional' ? '选做' : '未知',
                task['done'] == null ? '暂无记录' : task['done'] ? '已完成' : '未完成',
                course['stage'],
                course['status'],
                course['history'] ? '历史' : '当前',
                course['route'],
                student['name'],
                student['account'],
            ]),
        ),
    };
    return [summary, courseSheet([member], true), tasks];
}
function groupSheets(scope: ExportAudience, members: ExportMember[]): WorkbookSheet[] {
    const active = members.filter((m) => m['student']['training'] === 'active');
    const groups = new Map<string, ExportCourse[]>();
    for (const member of members) {
        for (const course of member['courses']) {
            const collection = groups.get(course['key']) ?? [];
            if (course['expected'] && member['student']['training'] === 'active' && !course['history'])
                collection.push(course);
            groups.set(course['key'], collection);
        }
    }
    const names = new Map(members.flatMap((m) => m['courses'].map((c) => [c['key'], c] as const)));
    const stage = (label: string) => active.filter((m) => m['student']['stage'] === label).length;
    const summary: WorkbookSheet = {
        name: '学习情况汇总',
        title: '学习情况汇总',
        summary: [
            ['学习路线', scope['route'], '统计院校', scope['school']],
            ['导出人数', members.length, '课程总数', groups.size],
            ['在训人数', active.length, '已退出人数', members.length - active.length],
            ['初阶在训人数', stage('初阶'), '中阶在训人数', stage('中阶')],
            ['导出范围', scope['range'], '统计说明', '仅统计当前在训应学成员'],
        ],
        headers: ['课程阶段', '课程名称', '应学人数', ...groupStatuses, '完成率', '学习路线', '课程版本'],
        rows: [...groups].map(([id, items]) => {
            const course = names.get(id)!;
            const counts = groupStatuses.map((status) => items.filter((c) => c['status'] === status).length);
            if (counts.reduce((n, x) => n + x, 0) !== items.length) throw new Error('应学成员的课程状态尚未核对完整');
            return [
                course['stage'],
                course['name'],
                items.length,
                ...counts,
                percent({ count: items.length, done: counts[5] }),
                course['route'],
                course['version'],
            ];
        }),
    };
    const people: WorkbookSheet = {
        name: '成员学习进度表',
        title: '成员学习进度表',
        headers: [
            '姓名',
            '账号',
            '学校',
            '年级',
            '部门',
            '营期',
            '分组',
            '身份',
            '培训状态',
            '学习路线',
            '当前阶段',
            '已结课',
            '总课数',
            '路线进度',
        ],
        rows: members.map((member) => {
            const s = member['student'];
            return [
                s['name'],
                s['account'],
                s['school'],
                s['grade'],
                s['department'],
                member['camp'],
                member['team'],
                roles(s),
                training(s),
                s['route'],
                s['stage'],
                ...totals(member['courses'].filter((c) => !c['history'])),
            ];
        }),
    };
    return [summary, people, courseSheet(members, false)];
}

// 返回前逐个核对预览账号、版本和导出行，不静默截断、去重或扩大范围。
export function learningWorkbook(scope: ExportAudience, data: ExportData) {
    const members = scope['members'];
    const personal = scope['mode'] === 'personal';
    const invalid = () => {
        throw new Error('导出对象或版本已变化，请重新预览');
    };
    if (
        !members.length ||
        (personal && members.length !== 1) ||
        data['scopeKey'] !== scope['scopeKey'] ||
        data['members'].length !== members.length
    )
        invalid();
    const byId = new Map(data['members'].map((m) => [m['student']['id'], m]));
    if (byId.size !== members.length || new Set(members.map((m) => m['id'])).size !== members.length) invalid();
    const ordered = members.map((student) => {
        const member = byId.get(student['id']);
        if (!member) return invalid();
        if ((['account', 'routeId', 'training'] as const).some((k) => member['student'][k] !== student[k])) invalid();
        const entries = member['courses'];
        const ids = new Set(entries.map((c) => c['key']));
        if (!ids.size || ids.size !== entries.length || ids.has('')) invalid();
        const keys = scope['courseKeys'].get(student['id']);
        if (!keys || keys.length !== entries.length || !keys.every((key) => ids.has(key))) invalid();
        for (const course of entries) {
            const count = course['required'];
            if (
                count &&
                (!Number.isSafeInteger(count['done']) ||
                    !Number.isSafeInteger(count['count']) ||
                    count['done'] < 0 ||
                    count['done'] > count['count'])
            )
                invalid();
            if (!personal && student['training'] === 'active' && course['history']) invalid();
        }
        return member;
    });
    const sheets = personal ? personalSheets(ordered[0]) : groupSheets(scope, ordered);
    return workbookBlob(sheets);
}

// 下载完成由浏览器管理，此处仅确认已发起。
export function startFileDownload(file: Blob, name: string) {
    const url = URL.createObjectURL(file);
    try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = name;
        anchor.click();
    } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    }
}
