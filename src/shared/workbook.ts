// 生成带有概要、固定表头、自动筛选与文本账号的多表工作簿，不解析或执行单元格公式。
import { packageWorkbook } from './packageWorkbook';

export type SheetCell = string | number | { fraction: number } | null | undefined;
export type WorkbookSheet = {
    name: string;
    title: string;
    headers: string[];
    summary?: SheetCell[][];
    rows: SheetCell[][];
};
const ns = 'http://schemas.openxmlformats.org/';
const main = ns + 'spreadsheetml/2006/main';
const rel = ns + 'officeDocument/2006/relationships';
const packageRel = ns + 'package/2006/relationships';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function xml(value: string) {
    if (value.length > 32767) throw new Error('单元格文字超出 Excel 上限，请缩小范围或分批导出');
    return value
        .replace(/_x([0-9A-Fa-f]{4})_/g, '_x005F_x$1_')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replace(
            /[^\t\n\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,
            (c) => '_x' + c.charCodeAt(0).toString(16).padStart(4, '0') + '_',
        );
}
function column(number: number) {
    let name = '';
    for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    return name;
}
function cell(value: SheetCell, reference: string, style: number) {
    if (value == null) return '<c r="' + reference + '" s="' + style + '"/>';
    if (typeof value === 'string')
        return (
            '<c r="' +
            reference +
            '" t="inlineStr" s="' +
            style +
            '"><is><t xml:space="preserve">' +
            xml(value) +
            '</t></is></c>'
        );
    const percent = typeof value === 'object';
    const n = percent ? value.fraction : value;
    if (!Number.isFinite(n) || (percent && (n < 0 || n > 1))) throw new Error('导出进度超出有效范围，请重新核对');
    return '<c r="' + reference + '" t="n" s="' + (percent ? 4 : 3) + '"><v>' + n + '</v></c>';
}
function row(values: SheetCell[], no: number, style: number, height?: number) {
    return (
        '<row r="' +
        no +
        '"' +
        (height ? ' ht="' + height + '" customHeight="1"' : '') +
        '>' +
        values.map((v, i) => cell(v, column(i + 1) + no, style)).join('') +
        '</row>'
    );
}
function worksheet(sheet: WorkbookSheet) {
    const header = (sheet['summary']?.length ?? 0) + 2;
    const width = sheet['headers'].length;
    const end = sheet['rows'].length + header;
    if (!width || width > 16384 || end > 1048576) throw new Error('数据超出工作表容量，请缩小范围后重试');
    const columns = sheet['headers']
        .map((title, i) => {
            const wide = /课程名称|路线|章节|任务名称|时间|依据|说明/.test(title);
            const size = wide ? 34 : i < 4 ? 24 : 18;
            return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + size + '" customWidth="1"/>';
        })
        .join('');
    const range = 'A' + header + ':' + column(width) + end;
    return (
        declaration +
        '<worksheet xmlns="' +
        main +
        '"><sheetViews><sheetView workbookViewId="0">' +
        '<pane ySplit="' +
        header +
        '" topLeftCell="A' +
        (header + 1) +
        '" activePane="bottomLeft" state="frozen"/>' +
        '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="21"/><cols>' +
        columns +
        '</cols><sheetData>' +
        row([sheet['title']], 1, 1, 28) +
        (sheet['summary'] ?? []).map((r, i) => row(r, i + 2, 5)).join('') +
        row(sheet['headers'], header, 2, 29) +
        sheet['rows']
            .map((r, i) => {
                if (r.length !== width) throw new Error('工作表列数和数据不一致，已中止生成');
                return row(r, header + 1 + i, 0);
            })
            .join('') +
        '</sheetData><autoFilter ref="' +
        range +
        '"/><mergeCells count="1"><mergeCell ref="A1:' +
        column(width) +
        '1"/></mergeCells></worksheet>'
    );
}

function styles() {
    const font = (size: number, color: string, bold = false) =>
        '<font>' +
        (bold ? '<b/>' : '') +
        '<sz val="' +
        size +
        '"/><color rgb="' +
        color +
        '"/><name val="Microsoft YaHei"/></font>';
    const fill = (color: string) =>
        '<fill><patternFill patternType="solid"><fgColor rgb="' +
        color +
        '"/><bgColor indexed="64"/></patternFill></fill>';
    const formats = [
        [0, 0, 49],
        [1, 2, 0],
        [2, 3, 0],
        [0, 0, 0],
        [0, 0, 9],
        [0, 4, 49],
    ];
    const cells = formats
        .map(
            ([fontId, fillId, numFmtId]) =>
                '<xf fontId="' +
                fontId +
                '" fillId="' +
                fillId +
                '" numFmtId="' +
                numFmtId +
                '" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1">' +
                '<alignment vertical="center" wrapText="1"/></xf>',
        )
        .join('');
    return (
        declaration +
        '<styleSheet xmlns="' +
        main +
        '"><fonts count="3">' +
        font(11, 'FF28334B') +
        font(14, 'FFFFFFFF', true) +
        font(11, 'FFFFFFFF', true) +
        '</fonts><fills count="5">' +
        '<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
        fill('FF3D396B') +
        fill('FF584F92') +
        fill('FFF1F2FB') +
        '</fills><borders count="1">' +
        '<border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="6">' +
        cells +
        '</cellXfs><cellStyles count="1">' +
        '<cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    );
}

// 只接收调用方授权后的明确列集合。名称与路径由工作表序号生成，外部文本只作单元格值。
export function workbookBlob(sheets: WorkbookSheet[]) {
    const names = new Set(sheets.map((s) => s['name']));
    if (!sheets.length || names.size !== sheets.length) throw new Error('工作表清单无效');
    const relationship = (id: number, kind: string, path: string) =>
        '<Relationship Id="rId' + id + '" Type="' + rel + '/' + kind + '" Target="' + path + '"/>';
    const relations = (body: string) =>
        declaration + '<Relationships xmlns="' + packageRel + '">' + body + '</Relationships>';
    const override = (path: string, kind: string) =>
        '<Override PartName="/xl/' + path + '" ContentType="' + mime + kind + '+xml"/>';
    const files: Record<string, string> = {};
    const identities: string[] = [];
    const links: string[] = [];
    const types: string[] = [];
    let bytes = 0;
    for (const [i, sheet] of sheets.entries()) {
        const no = i + 1;
        const path = 'worksheets/sheet' + no + '.xml';
        const result = worksheet(sheet);
        bytes += new TextEncoder().encode(result).byteLength;
        // 浏览器内同步生成仅用于小型工作簿，避免将超大名单分段截断成不完整下载。
        if (bytes > 32 * 1024 * 1024) throw new Error('工作簿超出浏览器本地生成范围，请缩小范围或分批导出');
        files['xl/' + path] = result;
        types.push(override(path, 'worksheet'));
        links.push(relationship(no, 'worksheet', path));
        identities.push('<sheet name="' + xml(sheet['name']) + '" sheetId="' + no + '" r:id="rId' + no + '"/>');
    }
    files['[Content_Types].xml'] =
        declaration +
        '<Types xmlns="' +
        ns +
        'package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        override('workbook.xml', 'sheet.main') +
        override('styles.xml', 'styles') +
        types.join('') +
        '</Types>';
    files['_rels/.rels'] = relations(relationship(1, 'officeDocument', 'xl/workbook.xml'));
    files['xl/workbook.xml'] =
        declaration +
        '<workbook xmlns="' +
        main +
        '" xmlns:r="' +
        rel +
        '"><sheets>' +
        identities.join('') +
        '</sheets></workbook>';
    files['xl/_rels/workbook.xml.rels'] = relations(
        links.join('') + relationship(sheets.length + 1, 'styles', 'styles.xml'),
    );
    files['xl/styles.xml'] = styles();
    return packageWorkbook(files);
}
