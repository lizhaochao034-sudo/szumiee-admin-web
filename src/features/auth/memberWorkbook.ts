// 复用工作簿读取器校验结构与公式，成员名单另校验账号类型和列范围。
import { readWorkbookRows } from '../course-library/courseWorkbook';

export const MEMBER_HEADERS = ['姓名', '账号', '学校', '年级', '专业'];
const encoder = new TextEncoder();
const base = 'http://schemas.openxmlformats.org/';
const main = base + 'spreadsheetml/2006/main';
const rel = base + 'officeDocument/2006/relationships';

// 仅检查已经通过共用读取器大小、路径、压缩方式和结构校验的工作表。
async function checkColumns(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const u16 = (i: number) => view.getUint16(i, true);
    const u32 = (i: number) => view.getUint32(i, true);
    let end = bytes.length - 22;
    while (end >= 0 && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
    if (end < 0) throw Error('无法读取 Excel 目录');
    const strings: string[] = [];
    const sheets: Document[] = [];
    let pos = u32(end + 16);
    for (let i = 0; i < u16(end + 10); i++) {
        const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + u16(pos + 28)));
        const start = u32(pos + 42);
        const offset = start + 30 + u16(start + 26) + u16(start + 28);
        const data = bytes.slice(offset, offset + u32(pos + 20));
        const compressed = u16(pos + 10) === 8;
        pos += 46 + u16(pos + 28) + u16(pos + 30) + u16(pos + 32);
        if (name !== 'xl/sharedStrings.xml' && !/^xl\/worksheets\/[^/]+\.xml$/i.test(name)) continue;
        let xml = '';
        if (compressed) {
            const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
            const decoder = new TextDecoder();
            let size = 0;
            while (true) {
                const chunk = await reader.read();
                if (chunk.done) break;
                size += chunk.value.length;
                if (size > 8 * 1024 * 1024) {
                    await reader.cancel();
                    throw Error('工作表过大，请使用模板');
                }
                xml += decoder.decode(chunk.value, { stream: true });
            }
            xml += decoder.decode();
        } else xml = new TextDecoder().decode(data);
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        if (name === 'xl/sharedStrings.xml') {
            for (const node of Array.from(doc.getElementsByTagNameNS('*', 'si'))) strings.push(node.textContent ?? '');
        } else sheets.push(doc);
    }
    if (sheets.length !== 1) throw Error('请使用只有一张工作表的名单模板');
    for (const doc of sheets) {
        let headerRow = '';
        const titles: string[] = [];
        for (const cell of Array.from(doc.getElementsByTagNameNS('*', 'c'))) {
            const ref = cell.getAttribute('r') ?? '';
            if (!cell.textContent?.trim()) continue;
            const row = ref.slice(1);
            if (!headerRow) headerRow = row;
            if (headerRow === row) {
                const value = cell.getAttribute('t') === 's' ? strings[Number(cell.textContent)] : cell.textContent;
                titles['ABCDE'.indexOf(ref[0])] = value?.trim() ?? '';
            }
            if (!/^[A-E]\d+$/.test(ref)) throw Error(ref + ' 有多余数据，请按模板填写');
            if (ref.startsWith('B') && !['s', 'str', 'inlineStr'].includes(cell.getAttribute('t') ?? ''))
                throw Error(ref + ' 账号请用文本格式填写');
        }
        if (MEMBER_HEADERS.some((title, i) => titles[i] !== title))
            throw Error('表头应为姓名、账号、学校、年级、专业，请使用新版模板');
    }
}

// 读取五列名单，导入失败时由页面保留原草稿。
export async function readMemberWorkbook(file: File) {
    if (!/\.xlsx$/i.test(file.name) || file.size > 1024 * 1024) throw Error('请选择不超过 1 MiB 的 .xlsx 文件');
    const rows = await readWorkbookRows(file, MEMBER_HEADERS);
    if (!rows.length || rows.length > 100) throw Error('每份名单须包含 1 至 100 行成员数据');
    await checkColumns(file);
    return rows.map((row) => row.fields);
}

// 生成小型无压缩 ZIP，仅写固定的 OOXML 文件。
function pack(files: Record<string, string>) {
    const blocks: Uint8Array<ArrayBuffer>[] = [];
    const directory: Uint8Array<ArrayBuffer>[] = [];
    let offset = 0;
    for (const [path, text] of Object.entries(files)) {
        const name = encoder.encode(path);
        const data = encoder.encode(text);
        let crc = -1;
        for (const b of data) {
            crc ^= b;
            for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
        const header = new Uint8Array(30);
        const h = new DataView(header.buffer);
        h.setUint32(0, 0x04034b50, true);
        h.setUint16(4, 20, true);
        h.setUint16(12, 33, true);
        h.setUint32(14, ~crc, true);
        h.setUint32(18, data.length, true);
        h.setUint32(22, data.length, true);
        h.setUint16(26, name.length, true);
        const entry = new Uint8Array(46);
        const dir = new DataView(entry.buffer);
        dir.setUint32(0, 0x02014b50, true);
        dir.setUint16(4, 20, true);
        entry.set(header.subarray(4), 6);
        dir.setUint32(42, offset, true);
        blocks.push(header, name, data);
        directory.push(entry, name);
        offset += header.length + name.length + data.length;
    }
    const end = new Uint8Array(22);
    const footer = new DataView(end.buffer);
    footer.setUint32(0, 0x06054b50, true);
    footer.setUint16(8, directory.length / 2, true);
    footer.setUint16(10, directory.length / 2, true);
    footer.setUint32(
        12,
        directory.reduce((n, b) => n + b.length, 0),
        true,
    );
    footer.setUint32(16, offset, true);
    return new Blob([...blocks, ...directory, end], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
}

// 所有单元格均为纯文本，五列均预设 Excel 文本格式。
export function exportMembers(rows: string[][]) {
    const isExport = rows.length > 0;
    const columns = [18, 24, 32, 16, 30]
        .map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" style="1" customWidth="1"/>`)
        .join('');
    const sheet = [MEMBER_HEADERS, ...rows]
        .map((row, i) => {
            const cells = row.map((value, k) => {
                const text = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
                const cell = `<c r="${'ABCDE'[k]}${i + 1}" t="inlineStr" s="${isExport && i === 0 ? 2 : 1}">`;
                return cell + `<is><t xml:space="preserve">${text}</t></is></c>`;
            });
            const header = isExport && i === 0 ? ' ht="26" customHeight="1"' : '';
            return `<row r="${i + 1}"${header}>${cells.join('')}</row>`;
        })
        .join('');
    const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    const relations = base + 'package/2006/relationships';
    const file = pack({
        '[Content_Types].xml': `<Types xmlns="${base}package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="xml" ContentType="application/xml"/>
 <Override PartName="/xl/workbook.xml" ContentType="${types}sheet.main+xml"/>
 <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}worksheet+xml"/>
 <Override PartName="/xl/styles.xml" ContentType="${types}styles+xml"/></Types>`,
        '_rels/.rels': `<Relationships xmlns="${relations}">
 <Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
        'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}">
 <sheets><sheet name="成员名单" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${relations}">
 <Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>
 <Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
        'xl/styles.xml': `<styleSheet xmlns="${main}">
 <fonts count="2"><font><sz val="11"/><color rgb="FF000000"/><name val="微软雅黑"/></font>
 <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="微软雅黑"/></font></fonts>
 <fills count="3"><fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
 <fill><patternFill patternType="solid"><fgColor rgb="FF45599E"/></patternFill></fill></fills>
 <borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs>
 <cellXfs count="3"><xf numFmtId="0" xfId="0"/><xf numFmtId="49" xfId="0" applyNumberFormat="1"/>
 <xf numFmtId="49" fontId="1" fillId="2" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">
 <alignment horizontal="center" vertical="center"/></xf></cellXfs>
 <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
        'xl/worksheets/sheet1.xml': `<worksheet xmlns="${main}">
 <sheetViews><sheetView workbookViewId="0">
 <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
 </sheetView></sheetViews>
 <cols>${columns}</cols><sheetData>${sheet}</sheetData></worksheet>`,
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = rows.length ? '成员名单.xlsx' : '成员名单模板.xlsx';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
