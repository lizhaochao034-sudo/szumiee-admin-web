// 保留旧个人学习记录 CSV 的原有字段白名单和防公式转义。不会发起额外读取。
import { courseLabels, type StudentDetail } from '../model';

// 导出仅覆盖已加载的该名学员和已有历史记录。
export function personalCsv(student: StudentDetail) {
    const rows: (string | number | null)[][] = [
        [
            '姓名',
            '账号',
            '路线',
            '课程',
            '版本',
            '助教',
            '课程状态',
            '课程进度',
            '章节',
            '章节进度',
            '任务',
            '完成状态',
        ],
    ];
    for (const course of student.courses) {
        const base = [
            student.name,
            student.account,
            student.route ?? '',
            course.name,
            course.version,
            course.tutor ?? '',
            courseLabels[course.state],
            course.percent,
        ];
        if (!course.chapters.length) rows.push(base);
        for (const chapter of course.chapters) {
            const section = [...base, chapter.name, chapter.percent];
            if (!chapter.tasks.length) rows.push(section);
            for (const task of chapter.tasks) {
                rows.push([...section, task.name, task.done === null ? '暂无记录' : task.done ? '已完成' : '未完成']);
            }
        }
    }
    if (rows.length === 1) rows.push([student.name, student.account, student.route ?? '']);
    // 对用户输入开头的表格公式符号转义，避免打开 CSV 时被当作公式。
    const csv = rows
        .map((row) =>
            Array.from({ length: rows[0].length }, (_, index) => {
                const text = String(row[index] ?? '');
                const cell =
                    typeof row[index] === 'string' && /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
                return '"' + cell.replaceAll('"', '""') + '"';
            }).join(','),
        )
        .join('\r\n');
    return new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
}
