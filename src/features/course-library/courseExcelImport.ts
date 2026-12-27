// 校验单课导入业务规则并生成当前草稿的章节替换内容。

import { sharedCourseLimits } from '../learning-data/sharedCourseRepository';
import { blankChapter, newTask, type DraftChapter } from './courseDraftRows';
import type { WorkbookChapter } from './courseWorkbook';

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
        if (row['tasks'].some((task) => [...task].length > limit)) {
            errors.push(label + '的单项任务文字超过 ' + limit + ' 字。');
        }
    }

    return { ordered, errors, taskCount };
}

// @param current 当前编辑态的章节，数组顺序为目标序号。
// @param rows 已预检的有序章节行。
// @returns 替换后的章节草稿。新增记录在保存时由后端分配 ID。

export type CourseImportMode = 'append' | 'replace';
// 位置和名称同时一致才复用原记录。按行号替换会误把旧资料和进度挂到另一章。
export function importCourseChapters(current: DraftChapter[], rows: WorkbookChapter[], mode: CourseImportMode) {
    const retained = mode === 'append' ? current : [];
    const added = rows.map((row, i) => {
        const existing = mode === 'replace' && current[i]?.name === row.chapterName ? current[i] : undefined;
        return {
            ...(existing ?? blankChapter()),
            name: row.chapterName,
            no: String(retained.length + i + 1),
            tasks: row.tasks.map((name, j) =>
                existing?.tasks[j]?.name === name ? existing.tasks[j] : newTask(name, String(j + 1)),
            ),
        };
    });
    return [...retained, ...added];
}

// 仅替换章节和任务，沿用表单中其余课程信息。
export function replaceCourseChapters(current: DraftChapter[], rows: WorkbookChapter[]) {
    return importCourseChapters(current, rows, 'replace');
}
