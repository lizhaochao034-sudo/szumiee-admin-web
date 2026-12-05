/**
 * @fileoverview 提供本地演示资料目录及可供下载的样例正文。
 *
 * 本地演示仓库的 listResourceOptions 直接返回该目录，下载正文固定写在 sample_text 中，
 * 不访问文件系统或接口。
 */

import type { LearningResource } from './types'

/**
 * 前端资料库样例，文件正文仅用于演示下载。
 *
 * resource_id 会被课程内容的 resource_ids 引用，directory 决定资料选择器中的目录层级。
 */
export const resourceOptions: LearningResource[] = [
  { resource_id: 'demo-c-notes', name: 'C 语言程序设计', file_name: 'C语言导学.txt', directory: '课程资料 / 初阶 / C语言', sample_text: 'C语言导学示例：先配置编译环境，再编译并运行第一个程序。' },
  { resource_id: 'demo-51', name: '51 单片机学习指南', file_name: '51单片机学习指南.txt', directory: '课程资料 / 初阶 / 51单片机', sample_text: '51单片机学习示例：从了解开发板和工程目录开始。' },
  { resource_id: 'demo-stm32', name: 'STM32 入门笔记', file_name: 'STM32入门笔记.txt', directory: '课程资料 / 初阶 / STM32', sample_text: 'STM32入门示例：建立工程后检查时钟和引脚配置。' },
  { resource_id: 'demo-report', name: '学习记录参考', file_name: '学习记录参考.txt', directory: '公共资料 / 学习指南', sample_text: '学习记录示例：记录目标、完成情况和复盘要点。' },
]
