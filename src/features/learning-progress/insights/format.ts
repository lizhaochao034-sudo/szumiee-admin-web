// 仅缺失值显示短横线，保留有效的零值。
export const numberText = (value: number | null | undefined) => value ?? '—';
export const percentText = (value: number | null | undefined) => (value == null ? '—' : value + '%');
