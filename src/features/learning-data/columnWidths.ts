// 初始列宽按常见字长分配。只估计文字所需空间，避免逐行读取布局引发回流。

// 取有内容的中间样本。上下限由各表的表头、筛选入口和最长常用内容决定。
export function typicalWidth(labels: string[], font: number, minimum: number, maximum: number) {
    const widths = labels
        .filter(Boolean)
        .map((label) => {
            let units = 0;
            for (const char of label) units += char.charCodeAt(0) < 128 ? 0.57 : 1;
            return units * font;
        })
        .sort((a, b) => a - b);
    if (!widths.length) return minimum;
    const middle = Math.floor(widths.length / 2);
    const typical = widths.length % 2 ? widths[middle] : (widths[middle - 1] + widths[middle]) / 2;
    return Math.min(maximum, Math.max(minimum, Math.ceil(typical)));
}
