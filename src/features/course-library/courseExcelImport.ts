// 校验单课导入业务规则并生成当前草稿的章节替换内容。

import { sharedCourseLimits } from '../learning-data/sharedCourseRepository';
import { blankChapter, newTask, type DraftChapter } from './courseDraftRows';
import type { WorkbookChapter } from './courseWorkbook';

// 只识别名称开头的一对完整标记，其他括号和正文保持原样。
export function parseTaskName(raw: string) {
    const text = raw.trim();
    const mark = /^(?:【([必选][做修])】|\[([必选][做修])\])/u.exec(text);
    const name = text.slice(mark?.[0].length ?? 0).trim();
    const requirement = mark ? ((mark[1] ?? mark[2]).startsWith('必') ? 'required' : 'optional') : null;
    return { name, requirement } as const;
}

// @param rows 工作簿提取的原始行。
// @returns 按章节序号排序的行及阻止替换的问题。
export function preflightCourseExcel(rows: WorkbookChapter[]) {
    const errors: string[] = [];
    const ordered = [...rows].sort((a, b) => Number(a['chapterNo']) - Number(b['chapterNo']));
    const taskCount = rows.reduce((count, row) => count + row['tasks'].length, 0);
    const courses = new Set(rows.map((row) => row['course']));
    const limit = sharedCourseLimits['name'];

    if (!rows.length) errors.push('请填写至少一章。');
    if (rows.length > sharedCourseLimits['chapters']) errors.push('当前草稿最多支持 100 章。');
    if (taskCount > 1000) errors.push('当前草稿最多支持 1000 项任务。');
    if (rows.length && (courses.size !== 1 || courses.has(''))) errors.push('请为每行填写同一门课程。');
    if (ordered.some((row, index) => !/^[1-9]\d*$/.test(row['chapterNo']) || Number(row['chapterNo']) !== index + 1)) {
        errors.push('章节序号须从 1 连续编号且不重复。');
    }
    for (const row of rows) {
        const label = '第 ' + row['rowNumber'] + ' 行';
        if (!row['chapterName'] || [...row['chapterName']].length > limit) {
            errors.push(label + '章节名称须为 1–' + limit + ' 字。');
        }
        if (row.tasks.length > 200) errors.push(label + '“本章任务”最多 200 项。');
        const seen = new Set<string>();
        row['tasks'].forEach((raw, index) => {
            const { name } = parseTaskName(raw);
            const cell = label + '“本章任务”第 ' + (index + 1) + ' 项';
            if (!name) errors.push(cell + '缺少任务名称。');
            else if ([...name].length > limit) errors.push(cell + '的单项任务文字超过 ' + limit + ' 字。');
            else if (seen.has(name)) errors.push(cell + '与本章其他任务同名，请核对。');
            seen.add(name);
        });
    }

    return { ordered, errors, taskCount };
}

// @param current 当前编辑态的章节，数组顺序为目标序号。
// @param rows 已预检的有序章节行。
// @returns 替换后的章节草稿。新增记录在保存时由后端分配 ID。

export type CourseImportMode = 'append' | 'replace';
// 预检和应用共用同一匹配表。仅位置与去标后的名称均一致才沿用原记录。
function matchChapters(current: DraftChapter[], rows: WorkbookChapter[], mode: CourseImportMode) {
    return rows.map((row, i) => {
        const existing = mode === 'replace' && current[i]?.name === row.chapterName ? current[i] : undefined;
        const tasks = row.tasks.map((raw, j) => {
            const { name, requirement } = parseTaskName(raw);
            const old = existing?.tasks[j];
            return { name, requirement, old: old?.name === name ? old : undefined };
        });
        return { row, existing, tasks };
    });
}

// 不分配临时 ID。性质变化与未变沿用互斥，二者都保留说明、时长和统计字段。
export function courseImportChanges(current: DraftChapter[], rows: WorkbookChapter[], mode: CourseImportMode) {
    const tasks = matchChapters(current, rows, mode).flatMap((chapter) => chapter.tasks);
    let kept = 0;
    let changed = 0;
    for (const { old, requirement } of tasks) {
        if (!old) continue;
        if (requirement && requirement !== old.requirement) changed++;
        else kept++;
    }
    const removed = mode === 'append' ? 0 : current.reduce((n, c) => n + c.tasks.length, 0) - kept - changed;
    return { added: tasks.length - kept - changed, kept, changed, removed };
}

// 应用仅改课程草稿，显式标记才允许改变旧任务的性质。
export function importCourseChapters(current: DraftChapter[], rows: WorkbookChapter[], mode: CourseImportMode) {
    const retained = mode === 'append' ? current : [];
    const added = matchChapters(current, rows, mode).map(({ row, existing, tasks }, i) => ({
        ...(existing ?? blankChapter()),
        name: row.chapterName,
        no: String(retained.length + i + 1),
        tasks: tasks.map(({ name, requirement, old }, j) => {
            if (old) return requirement ? { ...old, requirement } : old;
            return {
                ...newTask(name, String(j + 1)),
                requirement: requirement ?? 'required',
                estimated_minutes: 30,
            };
        }),
    }));
    return [...retained, ...added];
}

// 仅替换章节和任务，沿用表单中其余课程信息。
export function replaceCourseChapters(current: DraftChapter[], rows: WorkbookChapter[]) {
    return importCourseChapters(current, rows, 'replace');
}
