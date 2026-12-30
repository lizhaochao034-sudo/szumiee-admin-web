// 编排参数、阶段与先修关系变换。
import { type Ref } from 'react';
import type { CourseRecord, RouteContent, Stage } from '../../learning-data/types';
import { type ArrangementTransform } from '../course-arrangement';

/**
 * 待应用调整的续行操作。
 *
 * guard 在用户确认如何处理当前调整后调用，参数是把调整合并进草稿的转换。
 */
export type GuardAction = (transform: ArrangementTransform) => void;

/**
 * 父组件持有的编排句柄，用于在切换路线、保存或发布前处理未应用的调整。
 *
 * 实现只暴露 guard：它可能同步执行回调，也可能先弹出确认框；回调收到的转换
 * 用于把当前调整原子地合并进草稿。
 */
export type RouteArrangementHandle = { guard: (next: GuardAction) => void };

/**
 * 保持路线内容不变。
 *
 * 无需调整或用户放弃调整时以它占位，让 guard 的回调签名保持统一。
 *
 * @param value 当前路线内容。
 * @returns 不经转换的原路线。
 */
export const keepArrangement: ArrangementTransform = (value) => value;

/**
 * 编排面板的输入契约。
 *
 * content 来自外层草稿；edit 缺省即只读，readOnly 会进一步关闭新建课程等入口；
 * 打开课程时只传课程 ID，具体内容由课程库读取。
 */
export type ArrangementProps = {
    content: RouteContent;
    viewRouteId?: string;
    hidden?: boolean;
    onEditSharedCourse?: (courseId: string) => void;
    courses: CourseRecord[];
    edit?: (transform: (content: RouteContent) => RouteContent) => void;
    disabled?: boolean;
    readOnly?: boolean;
    loadCourse?: (courseId: string, signal: AbortSignal) => Promise<CourseRecord>;
    ref?: Ref<RouteArrangementHandle>;
    onPendingChange?: (pending: boolean) => void;
    selection?: { stageId: string; courseId: string };
    requestedSelection?: { stageId: string; courseId: string };
    onCreateCourse?: (stageId: string, resume?: (id?: string) => void) => void;
    enableEdit?: () => void;
    onOpenSharedCourse?: (courseId: string) => void;
};

/**
 * 读取阶段在按钮、下拉框和弹窗标题中使用的标签。
 *
 * 阶段没有独立名称，展示文案直接取等级（初阶、中阶、高阶），与 STAGE_LEVELS 的
 * 顺序一起决定看板中的排列顺序。
 *
 * @param stage 要展示的阶段。
 * @returns 阶段的等级标签。
 */
export function stageName(stage: Stage) {
    return stage.level;
}
