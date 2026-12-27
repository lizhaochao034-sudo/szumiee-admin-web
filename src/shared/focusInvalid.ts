// 将首个错误定位到所属编辑区，避免被固定标题或底栏挡住。
export function focusInvalid(root: HTMLElement | null) {
    const field = root?.querySelector<HTMLElement>('[aria-invalid="true"], input:invalid, textarea:invalid');
    if (!field) return false;
    const group = field.closest('details');
    if (group) group.open = true;
    field.scrollIntoView({ block: 'center', inline: 'nearest' });
    field.focus({ preventScroll: true });
    return true;
}
