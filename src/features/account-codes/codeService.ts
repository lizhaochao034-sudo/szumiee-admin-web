// 账号编码的前端服务边界，等待学校和专业编码接口。
import type { Catalog, Kind, Entry } from './codes';

// 仅约定页面所需的读写能力。接入后由服务端返回完整配置和实际关联人数。
// null 表示接口尚未提供。没有名单推算、本机持久化或新建账号的回退逻辑。
export type CodeService = {
    load: (signal: AbortSignal) => Promise<Catalog | null>;
    save?: (change: { kind: Kind; original?: Entry; entry: Entry }, signal: AbortSignal) => Promise<Catalog>;
};

// 未接入时返回空配置标志，页面保留控件和提示。
export const codeService: CodeService = { load: async () => null };
