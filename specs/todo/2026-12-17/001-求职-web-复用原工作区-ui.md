---
name: 'todo-spec'
version: '1.1.0'
title: '求职 Web 复用原工作区 UI'
type: 'todo-spec'
status: 'todo'
source: 'user-prompt'
description: 'Lightweight executable TODO spec for ordered task execution and checkpoint recording.'
category: 'todo'
triggers:
  - 'todo'
  - 'task-list'
  - 'checkpoint'
  - 'verification'
appliesTo:
  - 'todo-specs'
  - 'task-execution'
  - 'checkpoints'
updated: '2026-06-21'
---

# 求职 Web 复用原工作区 UI

## 任务说明

保留求职端整体布局和业务，直接复用原物业智能体的工作区主题、导航与对话组件，验证桌面和窄屏交互，不修改原项目或恢复物业业务。

## 执行清单

- [x] 保留求职端整体布局和业务，直接复用原物业智能体的工作区主题、导航与对话组件，验证桌面和窄屏交互，不修改原项目或恢复物业业务。

## 执行协议

- 开始前必须先调用 `spec_context`，确认当前 TODO 上下文。
- AI 必须按未勾选 TODO 从上到下执行。
- 完成任务后把对应项改成 `[x]`。
- 无法完成的任务保持 `[ ]`，并在任务下方写明阻塞原因。
- 阶段完成后调用 `spec_checkpoint`，记录实际行为、验证结果、风险和阻塞。

## Guidance

- 原则不在本文件展开；需要校准时先调用 `spec_guidance_list` 查看索引，再用 `spec_guidance_read` 按 name 读取。
- 工程原则读取 `engineering`（`specs/guidance/engineering.md`），UI/UX 原则读取 `ui-ux`（`specs/guidance/ui-ux.md`）。
- spec 写作、Git 提交、PR 工作流或实现后自查需要时，分别读取 `spec-writing`、`git-commit`、`pr-submit`、`quality-review` guidance。

## 执行记录

- 记录来源：只能记录已阅读代码、已修改代码、测试结果或用户确认的事实。
- 功能全过程：按功能点记录触发入口、输入与前置状态、执行步骤、输出结果和副作用。
- 分支条件：完成后补充实际存在的正常、失败、边界、权限和状态分支，不只写一句结果。
- 默认参数行为：完成后补充源码里的默认值、配置来源、覆盖规则以及未传参数时的完整流程。
- 边界处理结果：完成后补充异常、空值、权限、状态等输入如何进入分支、在哪里返回、是否产生副作用。
- 验证结果：完成后记录验证命令、覆盖的流程分支和关联文件。
- 禁止事项：不要把猜测、常识或“看起来合理”的行为写成事实。

## 进度记录

- 时间：2026-12-17T03:28:31.501Z
- 摘要：共享品牌行与场景组件，复用工作区主题、原 Logo 和 Ant Design X Sender。双端以主动发送替代勾选。

### 完成摘要

- 共享品牌行与场景组件，复用工作区主题、原 Logo 和 Ant Design X Sender。双端以主动发送替代勾选。

### 已完成清单

- 保留求职端整体布局和业务，直接复用原物业智能体的工作区主题、导航与对话组件，验证桌面和窄屏交互，不修改原项目或恢复物业业务。

### 变更文件

- 未记录

### 验证结果

- passed `Web: typecheck, lint, check:i18n, test, build`
- passed `小程序: typecheck, lint, check:i18n, test`
- passed `Playwright: 1440x900 / 390x844 导航、折叠、按钮与回车提交、草稿保留`

### 行为记录

1. 未提供已验证行为
  - 条件：未提供来自代码、测试或用户确认的条件
  - 触发入口：未记录
  - 输入与前置状态：未记录
  - 执行过程：未记录
  - 输出结果：未记录
  - 副作用：未记录
  - 默认行为：未验证
  - 边界处理：未验证
  - 结果摘要：不可作为真实行为事实
  - 验证：未提供验证证据
  - 关联文件：未记录

### 风险

- 模型不可用，未验证实际生成；微信真机未验收。

### 阻塞

- 无
