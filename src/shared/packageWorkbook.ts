// 复用现有人员工作簿的无压缩 ZIP 容器，目录与文件头共用同一 CRC32。
import { crc32 } from './crc32';
const encoder = new TextEncoder();

// 生成小型无压缩 ZIP，仅写固定的 OOXML 文件。
export function packageWorkbook(files: Record<string, string>) {
    const blocks: Uint8Array<ArrayBuffer>[] = [];
    const directory: Uint8Array<ArrayBuffer>[] = [];
    let offset = 0;
    for (const [path, text] of Object.entries(files)) {
        const name = encoder.encode(path);
        const data = encoder.encode(text);
        const crc = crc32(data);
        const header = new Uint8Array(30);
        const h = new DataView(header.buffer);
        h.setUint32(0, 0x04034b50, true);
        h.setUint16(4, 20, true);
        h.setUint16(12, 33, true);
        h.setUint32(14, crc, true);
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
