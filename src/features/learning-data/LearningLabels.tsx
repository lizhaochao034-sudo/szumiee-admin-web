// 路线、课程和学习详情共用任务文字及配色。未设置不推断为选做。
import { AdminShortTag } from '../../shared/AdminDisplay';
import type { TaskRequirement } from './types';
import './learning-labels.css';

// 任务性质与是否计入旧版进度独立。
export function TaskNature({ value }: { value?: TaskRequirement | null }) {
    const label = value === 'required' ? '必做' : value === 'optional' ? '选做' : '未设置';
    return <AdminShortTag className={'learning-nature ' + (value ?? 'unknown')}>{label}</AdminShortTag>;
}
