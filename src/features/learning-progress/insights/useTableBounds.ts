// 以内容宽度决定学习名单的列模式，不复制隐藏表头或复选框。
import { useTableSpace } from '../../../shared/useTableSpace';

export type Density = 'full' | 'narrow' | 'cards';

export function useTableBounds() {
    const { table, width } = useTableSpace('--li-agent');
    const density: Density = !width || width >= 920 ? 'full' : width >= 660 ? 'narrow' : 'cards';
    return { table, density };
}
