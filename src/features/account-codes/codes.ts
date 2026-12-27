// V2 账号编码类型、位数规则与表单校验。
export type Kind = 'school' | 'major';
export type Entry = { name: string; code: string; enabled: boolean; associated?: number };
export type Catalog = Record<Kind, Entry[]>;
export const labels = { school: '学校', major: '专业' };
export const widths = { school: 3, major: 2 };

// V2 规则举例只用于展示或预览，不计入配置列表和可用编码。
export const example: Catalog = {
    school: [{ name: '深圳大学', code: '000', enabled: true }],
    major: [{ name: '生物医学工程', code: '00', enabled: true }],
};
export const pendingNotice = '编码配置接口待接入，暂不能读取或保存编码。';

// 从当前类别查找仍可用的定长编码，保留前导零。
export function nextCode(kind: Kind, rows: Entry[]) {
    const width = widths[kind];
    const used = new Set(rows.map((row) => row.code));
    for (let n = 0; n < 10 ** width; n++) {
        const code = String(n).padStart(width, '0');
        if (!used.has(code)) return code;
    }
    return '';
}

// 编辑时排除当前记录，分别返回名称与编码错误。
export function validate(kind: Kind, rows: Entry[], entry: Entry, original?: Entry) {
    const label = labels[kind];
    const name = entry.name.trim();
    const valid = kind === 'school' ? /^[0-9]{3}$/.test(entry.code) : /^[0-9]{2}$/.test(entry.code);
    return {
        name: !name
            ? '请输入' + label + '名称'
            : rows.some((row) => row !== original && row.name === name)
              ? label + '名称已存在'
              : '',
        code: !valid
            ? '请输入 ' + widths[kind] + ' 位数字'
            : rows.some((row) => row !== original && row.code === entry.code)
              ? '编码已被占用，请更换'
              : '',
    };
}
