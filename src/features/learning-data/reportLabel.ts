// 仅使用接口确认的课程汇报要求，缺失时明确区分未知与无需汇报。
export function reportLabel(required?: boolean | null) {
    return required == null ? '汇报要求待确认' : required ? '需要汇报' : '无需汇报';
}
