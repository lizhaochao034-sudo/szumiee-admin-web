// 学习情况的可选能力。正式应用未接入新权限时没有默认下载或管理员结课实现。
import { createContext } from 'react';
import type { FactLookup } from './courseFacts';
import type { StudentDetail, StudentRosterRow, ProgressCount, ProgressTask } from '../model';
import type { LearningStatus } from './rosterModel';
import type { StudyRecord } from './profileModel';

export type ExportMode = 'personal' | 'collective' | 'batch';
export type ExportAudience = {
    mode: ExportMode;
    members: StudentRosterRow[];
    route: string;
    school: string;
    range: string;
    scopeKey: string;
    courseKeys: Map<string, string[]>;
};

export type ExportCourse = {
    key: string;
    name: string;
    stage: string;
    route: string;
    version: string;
    history: boolean;
    expected: boolean;
    tutor?: string;
    status: LearningStatus;
    required?: ProgressCount;
    report?: string;
    reviewer?: string;
    method?: string;
    operator?: string;
    finished?: string;
    evidence?: string;
    tasks?: { chapter: string; task: ProgressTask }[];
};
export type ExportMember = {
    student: StudentRosterRow;
    courses: ExportCourse[];
    camp?: string;
    team?: string;
};
export type ExportData = { scopeKey: string; members: ExportMember[] };

export type PassCourse = { record: StudyRecord; report: string; status: LearningStatus };
export type PassItem = { key: string; success: boolean; message: string };
export type PassRequest = {
    studentId: string;
    routeId: string;
    stage: string;
    mode: 'course' | 'stage';
    courses: { key: string; id: string; versionId: string }[];
    evidence?: string;
    requestId: string;
};
export type DirectPass = {
    eligible: (student: StudentDetail, current: StudyRecord[]) => PassCourse[];
    submit: (request: PassRequest) => Promise<PassItem[]>;
    reconcile: (request: PassRequest) => Promise<PassItem[] | undefined>;
};

// 适配层只接收经授权的整份快照，不允许组件通过逐人查询或循环教师确认实现缺失能力。
export type LearningActions = {
    facts?: FactLookup;
    exportData?: (scope: ExportAudience, signal: AbortSignal) => Promise<ExportData>;
    directPass?: DirectPass;
};
export const LearningActionContext = createContext<LearningActions>({});
