# AGENTS.md — 物业业务中枢智能体（`aether-pm-hub`）工程宪法与开发指南

> 面向所有人类开发者与 AI 编程助手。**动任何代码前先读本文**。
> `AGENTS.md` 是**工程宪法与不可逾越的红线**，`docs/` 是**架构、协议与 UI 设计基线**（入口：[docs/README.md](./docs/README.md)），两者同时生效。

---

## 1. 项目定位与硬边界

`aether-pm-hub` 是面向传统物业企业与集团（如城投系）的 **AI 业务中枢与多租户 SaaS 管理平台**（支持 `DEPLOYMENT_MODE=saas | standalone` 双模部署）。

1. **严禁耦合垂直物业业务 CRUD**：本仓库**绝不**建设巡检、工单、设备台账、承接查验、物业收费等传统业务表与业务页面。所有老系统能力统一由外部定制层通过 **MCP 协议（拉取/执行）** 与 **主动事件协议（推送/触发）** 接入。
2. **单云端大脑原则**：全系统只有 Go 后端一套 Agent 编排引擎（Eino ADK）。Web、Desktop、App、微信小程序多端**必须登录后使用**，共享同一套用户体系、会话状态与 OpenAI Responses 事件流；Desktop 只作为**反向本地工具执行器**（无 LLM、无 Agent Loop），不引入第二套本地编排引擎。
3. **前台克制、后台专业**：
   - 前台工作台（Web `/`、Desktop 主界面）严格收敛为 WorkBuddy 极简 5 模块：**新建项目、助理（连微信）、连接器（MCP+事件）、定时任务、卷宗库**，禁止堆砌未落地的独立业务菜单；
   - 管理员从左下角账号浮层点击「进入管理后台」进入 `/admin/*` 标准企业级控制台（去重单套菜单：`概览看板`、`Agent管理`、`计费中心`、`系统管理`、`租户管理`；超管通过顶部栏切换「平台全局基线 ⇄ 租户视角」，参数与字典遵循 `COALESCE(租户覆盖值, 平台默认值)` 继承覆盖机制）。

---

## 2. 锁定技术栈与最新依赖基线（2026-11 实测）

新增依赖前必须先核对本表；**全仓禁止引入 `shadcn` / `Radix` / `@ant-design/v5-patch-for-react-19` / `better-sqlite3` / `uni-app` / `Taro` / `antd-mini`**。

| 端 | 目录 | 锁定技术栈与版本基线 |
|---|---|---|
| **云端中台** | `backend/` | **Go 1.26.0**、Gin `v1.12.0`、GORM `v1.31.2`、Goose `v3.30.2`、PostgreSQL 18、Redis 8、CloudWeGo Eino `v0.9.23`、Casbin `v2.135.0`、`shopspring/decimal v1.6.0`、Gotenberg 8 |
| **Web 后台与网页对话** | `web/` | **React `19.3.1`**、Vite `8.4.0`、TypeScript `7.0.2`、**Ant Design `6.7.2`**（纯 CSS Variables）、`@ant-design/x 2.10.0`、`@ant-design/x-markdown 2.10.0`、`@ant-design/icons 6.3.4`、`@ant-design/pro-components 2.8.10`、ECharts `6.1.0`、Zustand `5.1.0`、`i18next 27.2.9` / `react-i18next 18.0.3` |
| **桌面端** | `desktop/` | **Electron `45.5.0`**、electron-vite `6.0.0`、electron-builder `26.18.0`、React `19.3.1`、**Ant Design `6.7.2`**、`@ant-design/x 2.10.0`、ECharts `6.1.0`、Zustand `5.1.0`、`i18next 27.2.9`、`@modelcontextprotocol/sdk 1.32.2`、`ws 8.23.0`、`zod 4.6.7`、`pdf-parse 2.4.5`、`mammoth 1.13.0`、内置 `node:sqlite`（WAL） |
| **移动端** | `app/` | **Flutter `3.50.1`（Dart `3.14.0`）**、`flutter_riverpod 3.5.0`、`go_router 18.1.4`、`dio 5.11.1`、`web_socket_channel 3.0.3`、`fl_chart 1.3.1`、`gpt_markdown 1.4.1`、`record 7.2.0`、`share_plus 13.3.1`、`flutter_secure_storage 11.2.0`、`gen-l10n`（ARB） |
| **微信小程序** | `miniprogram/` | **原生微信小程序（TypeScript + `glass-easel` + Skyline 渲染引擎）**、**`tdesign-miniprogram >= 1.18`**（内置 `t-chat-*` AI 对话套件与纯 CSS Variables 主题）、`echarts-for-weixin`（Canvas 2D）、原生 `wx.connectSocket` / `RecorderManager` / `wx.openDocument` / `wx.shareFileMessage` |

---

## 3. 标准工程目录与模块边界（可扩展性 & 可维护性）

```text
物业智能体/
├── AGENTS.md               # 本文件（工程宪法）
├── backend/                # Go 云端多租户中台（生产经 SPA_DIST_PATH 单端口托管 web/dist）
├── web/                    # React 19 + Ant Design 6 + Ant Design X（前台 / + 管理后台 /admin/*）
├── desktop/                # Electron 45 桌面端（严格对齐 termpilot: src/{main,preload,renderer,shared}）
├── app/                    # Flutter 移动端（对标 dsh-Go: packages/hub_client/ + lib/ui/{shell,chat,theme}/）
├── miniprogram/            # 原生微信小程序（TypeScript + glass-easel + Skyline + tdesign-miniprogram）
├── contracts/              # 多端共享契约（OpenAPI 3.1 / 实时协议 JSON Schema / 黄金测试样本）
├── docs/                   # 架构、协议、数据库基线与三端 UI 设计文档
├── deploy/                 # Docker Compose（dev/prod）、反向代理与一键备份恢复脚本
└── .github/workflows/      # CI 门禁与多端发布工作流
```

### 3.1 跨层隔离红线
- **Go 后端 (`backend/internal/`)**：
  - 按业务域划分：`module/{iam,gateway,billing,agent,toolbridge,mcphub,eventhub,propcalc,assistant,scheduler,dossier,file,audit}`。
  - 跨域只允许调用目标域暴露的 `contract` 接口，**禁止跨域直接操作其他域的数据库表**。
  - 框架隔离：`github.com/cloudwego/eino` **只允许出现在 `internal/module/agent/engine/einoimpl/`**，业务层只依赖抽象接口 `agent.Engine`。
  - 装配集中在 `internal/router/wire.go`，路由按域拆分在 `routes_*.go`，禁止把业务逻辑写进路由闭包或 Controller。
- **Web 端 (`web/src/`)**：
  - `src/api/client.ts` 是唯一 HTTP/WSS 传输出口（负责 JWT 刷新、租户头、统一 `err_key` 国际化映射），**禁止页面直接裸调 `fetch` / `axios`**。
  - 前台工作台（`pages/workspace/`）与后台管理（`pages/admin/`）路由与状态分离，公共对话组件收敛在 `components/chat/`（与 `desktop/` 保持同一契约）。
  - 路由与侧边栏是代码资产（`src/router/adminMenus.ts`），严禁服务端下发菜单树。
- **Desktop 端 (`desktop/`)**（严格对齐 `termpilot`）：
  - 四段式隔离：`src/main/`（含 `index.ts`、`ipc.ts`、`i18n.ts`、`window-chrome.ts`、`services/`、`worker/`）、`src/preload/index.ts`、`src/renderer/src/`、`src/shared/`（含 `locales/{zh,en}.json`、`ipc-channels.ts`、`protocol.ts`、`types.ts`）。
  - `@/` 仅指向 `src/renderer/src`，**主进程严禁引用 `@/`**；渲染进程必须开启 `sandbox: true` 与 `contextIsolation: true`，只经 `window.api` 通信，严禁暴露 Node 原语。
- **Flutter App (`app/`)**（严格对齐 `dsh-Go`）：
  - 纯 Dart 协议包 `packages/hub_client/` 严禁依赖任何 Flutter UI 包，必须可独立运行全量单元测试。
  - UI 按 `lib/ui/{shell,chat,theme}` 与 `lib/features/` 清晰分包，禁止把网络请求与状态变更写进 Widget `build()` 方法。
- **微信小程序 (`miniprogram/`)**（原生 TypeScript + `tdesign-miniprogram` + Skyline）：
  - `src/api/client.ts` 与 `src/api/ws.ts` 是唯一网络/WSS 传输出口，**禁止页面或组件直接裸调 `wx.request` / `wx.connectSocket`**。
  - 仅承接前台极简 5 模块轻量化交互（对话、写操作审批、助理、连接器、定时任务、卷宗预览转发），**严禁把 `/admin/*` 管理后台塞进小程序**。

---

## 4. 后端安全、多租户与数据宪法（继承《以太云》成熟经验）

1. **多租户 fail-closed 隔离**：
   - 所有业务表强制 `tenant_id NOT NULL`；读/写判定统一走 `middleware.Access` 单一门面（`Require` / `TenantID` / `OwnsRow` / `CheckRow`），空租户或越权一律拒绝（`1 = 0` / `403`），禁止手写散落的租户 `if` 判断。
   - `DEPLOYMENT_MODE=standalone` 时启动期锁定唯一默认租户 `default`，拒绝不匹配的租户头。
2. **权限与防提权五铁律**：
   - 唯一操作注册表 `opregistry`：HTTP 路由与 MCP 工具共用同一权限点声明，禁止重复维护。
   - Casbin `subject` 强制使用 `role:<role_id>`（绝不用角色 `code`，防跨租户同名合并）。
   - 授权必须为当前操作者权限的**真子集**（`PermsProperSubset`）；禁止修改自己角色、禁止操作同级或上级账号、超管角色不可经接口分配。
3. **认证、凭据与文件安全**：
   - 令牌有效性唯一判据为 Redis 会话存在（`session:{channel}:{userID}:{accessJTI}`），登出/停用/改密立即删会话，**不另建 JWT 黑名单**。
   - 上游模型 API Key、MCP 鉴权头、事件源 HMAC 密钥、微信通道 Secret 一律 `AES-256-GCM` 加密落库，接口永不回显明文。
   - 附件与卷宗库文件统一走对象存储预签名直传与限时 HMAC 签名预览，**登录 Token 绝不进入 URL**。
4. **工程稳定性与迁移规范**：
   - 数据库结构变更一律走 Goose embed 迁移（启动自动执行 + PG 会话锁防并发），高频日志表（`llm_usage_logs` / `event_logs` / `tool_audit_logs`）强制按月分区。
   - 后台协程一律走 `pkg/async.Go`（带 recover 与任务名，**禁止裸 `go func()`**）；限流走 `pkg/ratelimit`；统一分页构造 `q.PageOf(list, total)`（硬上限 `200`）；统一模糊查询转义 `pkg/bind.Like`。
5. **计费防打穿与金额计算铁律**：
   - 全平台统一人民币（`CNY` / `¥`）核算（无积分换算），全部单价、真实成本、余额与限额计算强制使用 `github.com/shopspring/decimal` 与 PostgreSQL `NUMERIC(20,6)`，**严禁使用 `float32`/`float64` 做金额运算**。
   - 采用极简 **「单一可用余额池 + `<= ¥0.00` 零点硬熔断」** 模型（无信用透支池、赠送金额直接计入可用余额并在流水中标记来源）；支持**部门 / 角色 / 用户**三维月度人民币预算限额；遵循 **「实时扣余额 + 明细逐笔查（`llm_usage_logs`）+ 流水按日汇总（`wallet_ledger`）」** 记账口径。
   - 非 BYOK 请求必须走两阶段 **「预冻结（`wallet_holds`）→ 钳位 `max_tokens` → 必达幂等结算（`context.WithoutCancel`）」**；多步 ReAct 每步独立预冻结与结算；客户端中途强断必须按已传输内容保守估算扣费；定时清理超时僵尸冻结额。
6. **主动事件与桌面反向工具护栏**：
   - 主动事件 Webhook 强制 `HMAC-SHA256` 验签 + ±300s 防重放 + `Idempotency-Key` 幂等 + 60s 时间窗防风暴聚合 + 每日事件 Token 预算熔断（超额降级 `notify_only`）。
   - 桌面端工具执行器默认**禁裸 Shell**、严格执行**目录白名单**（防 `../` 与符号链接逃逸）、所有写操作必须验签 `confirm_ticket_id`、大产物走预签名直传绝不塞进 WSS 控制帧。

---

## 5. 企业级前端 UI、侧边栏、表格分页与性能硬性规范

面向传统物业与城投甲方，所有管理后台与工作台页面必须达到**一线商业企业级系统标准**：

### 5.1 侧边栏与导航规范
- **静态配置 + 权限裁剪 + 视角继承覆盖**：`/admin/*` 菜单彻底消除平台与租户的重复导航，收敛为 `概览看板`、`Agent管理`、`计费中心`、`系统管理`（含系统参数配置与数据字典）、`租户管理`（仅超管 SaaS 模式可见）；平台超管通过顶部视角切换器在「平台全局默认基线」与「具体租户视角」间无缝切换，配置与字典采用「平台默认兜底 + 允许覆盖开关 + 租户按需覆盖/一键恢复默认」机制。侧边栏由通用递归菜单树组件渲染（父子菜单均带图标），支持平滑收起/展开（状态持久化到本地）、手风琴分组、多页签 `TagsView`、面包屑与页面标题自动联动。
- **零闪烁与无权保护**：登录态与权限点就绪前展示标准骨架屏；无权访问的路由直接渲染规范 `403` 页或回退至 `/` 工作台，绝不出现「菜单闪现又消失」。

### 5.2 企业级表格与分页规范（`ProTable` / `Table`）
1. **强制服务端分页**：所有列表接口统一接收 `page`（默认 1）、`page_size`（默认 20，可选 `10/20/50/100`，服务端硬上限 `200`）与 `sort_by / sort_order`，**禁止拉全表到前端做内存分页**。
2. **URL 状态同步**：列表页的筛选条件、当前页码、每页条数与 Tab 状态必须同步到 URL Query，保证浏览器刷新、详情页返回、分享链接时列表位置与筛选项完全不丢失。
3. **标准企业表格结构**：
   - 顶部可折叠的多条件查询栏（重置 / 查询 / 展开收起）；
   - 表格工具栏（主操作按钮 + 批量操作条 + 导出 + 列显隐设置 + 表格密度切换 + 刷新）；
   - 固定表头（`scroll={{ x: 'max-content', y: ... }}`）与右侧固定操作列（`fixed: 'right'`，操作项 ≤ 3 个，多余收纳进「更多 ▾」下拉）；
   - 等宽数字右对齐（金额、Token、次数、比例强制 `font-variant-numeric: tabular-nums`）；长文本单行省略并配 `ellipsis={{ showTitle: false }}` + `Tooltip`；
   - 明确区分「首次加载骨架屏」「搜索无结果空态」「接口异常重试态」，禁止白屏或死转圈。
4. **表单与危险操作规范**：
   - 新建/编辑优先走 Ant Design 6 **可拖拽调宽右侧 `DrawerForm`**（保留列表上下文，表单内校验与提交防重连点 `loading`）；
   - 删除、停用租户、撤销密钥、Agent 写操作审批统一走居中 **`Modal`**（`maskClosable={false}`，底部按钮严格「取消 `108px` + `gap ≥ 24px` + 确认按钮」）。

### 5.3 三端性能硬性指标与实现红线
- **Web & Desktop（React 19 + Ant Design 6）**：
  - 路由级 `React.lazy` 懒加载；构建配置 `manualChunks` 将 `antd`、`@ant-design/x-markdown`、`echarts`、`@ant-design/pro-components` 独立拆包，保障首屏加载与冷启动速度。
  - **流式对话防抖节流**：WSS 收到高频 `*_text.delta` 时，按 **33~50ms 帧窗口合批更新**状态，严禁每个 token 触发整棵消息列表重渲染；所有 Zustand 消费必须使用细粒度 selector（禁止 `const state = useStore()` 全量订阅）。
  - **大列表虚拟化**：日志、流水、长卷宗列表超过 200 行或高频滚动视图必须开启 Ant Design 6 `Table virtual` 虚拟滚动；对话历史窗口化渲染，避免 DOM 节点无限膨胀。
  - **杜绝重复请求**：同一列表/详情挂载期间自动防抖与 `AbortController` 取消过时请求（快速切页、连续筛选不产生竞态覆盖）。
- **Flutter App**：
  - 对话列表采用 `ListView.builder(reverse: true)` 回合块倒序贴底，杜绝流式撑高跳屏；流式文本按 33ms 合批刷新并配合 `RepaintBoundary` 与 `const` 组件，确保真机稳定 60~120fps。
  - 严禁在主 Isolate 解析大 JSON 或处理图片压缩，耗时解码走 `compute()` / 后台 Isolate。
- **微信小程序（`miniprogram/`）**：
  - 全局启用 `glass-easel` 与 Skyline（复杂 Markdown 页支持按页兜底 WebView）；高频流式文本必须按 **33~50ms 窗口合批** 并通过**局部路径 `setData`** 更新（如 `setData({ ['turns[3].markdown']: next })`），严禁逐 Token 全量 `setData` 整组消息列表。
- **Go 后端**：
  - 列表页严禁循环查库（N+1）：关联展示名（用户/租户/组织）必须同次请求批量 `IN (...)` 查询映射。
  - 高频查询列必须有对应复合索引（租户列在前）；大模型流式代理严格零缓冲 `Flush()` 透传；热点配置/权限/余额预检走 Redis/短 TTL 内存缓存。

---

## 6. 国际化（`i18n`）与视觉一致性红线

- **零硬编码 UI 文案**：
  - Web & Desktop 全部可见文本统一经 `t('namespace.key')` 读取 `locales/{zh,en}.json`（Desktop 主进程通过 `src/main/i18n.ts` 共用 `src/shared/locales/`），切换语言同步联动 Ant Design 6 `<ConfigProvider locale={zhCN | enUS}>` 与后端 `users.locale`。
  - Flutter App 全部文案走 `lib/l10n/app_{zh,en}.arb`（`gen-l10n`）。
  - 微信小程序全部文案走 `miniprogram/src/i18n/locales/{zh,en}.json`，切换语言同步联动 `users.locale`。
  - Go 后端错误统一返回 `{ code, err_key, params, message }`，前端按 `err_key` 本地化渲染。
- **零裸色值**：全站色彩严格从 `antdTheme.ts`（Ant Design 6 纯 CSS Variables）、Flutter `palette.dart` 与小程序 `app.wxss`（`tdesign-miniprogram` CSS Variables）读取，满足 WCAG 2.2 AA 对比度（正文 ≥4.5:1，控件边界 ≥3:1）。

---

## 7. 自动化门禁、契约防漂移、可观测性与安全发布基线

### 7.1 架构边界自动化门禁（进 CI，不靠人工自觉）
- **Go 静态门禁**：CI 自动阻断 `einoimpl/` 外 import `cloudwego/eino`、业务层出现裸 `go func()`、未登记 `opregistry` 的受保护路由、未进 seed 的 `sys_configs` 键、以及 Goose 迁移版本号冲突或缺失 `-- +goose Up`。
- **Web & Desktop ESLint / 脚本门禁**：禁止 `src/api/client.ts` 外直接导入 `axios` / `fetch`；禁止 Desktop `src/main/` 引用 `@/`；**CI 自动校验 `zh.json` 与 `en.json` key 集合全等**（严禁漏翻或死 key）。
- **Flutter 门禁**：`packages/hub_client/` 严禁 `import 'package:flutter/...'`；CI 强制 `dart analyze --fatal-infos` 零告警。
- **微信小程序门禁**：禁止 `src/api/client.ts` / `src/api/ws.ts` 外直接裸调 `wx.request` / `wx.connectSocket`；CI 校验 `miniprogram/src/i18n/locales/{zh,en}.json` key 集合全等及 `tsc --noEmit` 零报错。

### 7.2 四端共享协议契约（防字段漂移）
- `contracts/` 为全仓协议事实源，存放 OpenAPI 3.1、OpenAI Responses 流、WSS 反向工具帧与主动事件信封的 JSON Schema 及**黄金测试样本（Golden Fixtures）**。
- Go、TypeScript（Web/Desktop）、Dart（App）三端单元测试共同反序列化同一套黄金样本，任何破坏性字段改动由 CI 直接拦截。

### 7.3 全链路可观测性与隐私脱敏日志
- **全链路追踪**：HTTP `X-Request-Id` 与 WSS 帧 `trace_id` 贯穿三端、Go 大脑、外部 MCP 与桌面工具执行器，故障按单 ID 完整串查。
- **结构化脱敏日志**：后端统一使用 Go `slog` 输出 JSON 日志，严禁打印 API Key、JWT、密码、用户手机号/身份证原文与完整客户业务明细。
- **运维探针与指标**：提供 `/healthz`（进程存活）、`/readyz`（PostgreSQL / Redis / Gotenberg 依赖就绪）与 `/metrics`（首字延迟 TTFT、上游错误率、WSS 在线电脑数、事件熔断次数、定时任务失败率）。

### 7.4 高危 P0 必测清单（常驻 CI）
以下 6 类高危场景必须有自动化回归用例，不得绕过：
1. **跨租户越权负例**：A 租户尝试读/写/删 B 租户的会话、卷宗、连接器、设备，必须 100% 拒绝；
2. **防提权负例**：普通/租户管理员尝试自升权、操作同级/上级账号或分配 `super_admin`，必须 100% 拒绝；
3. **写操作确认防重放**：伪造、过期、已消费或跨用户使用 `confirm_ticket_id`，必须拒绝；
4. **主动事件防风暴**：HMAC 篡改拒收、超 ±300s 重放拒收、60s 同事件聚合、超每日预算降级 `notify_only`；
5. **桌面安全护栏单测**：路径穿越（`../`）、符号链接逃逸白名单目录、大文件超限拒绝；
6. **真 PostgreSQL 迁移测试与冒烟测试**：修改迁移 SQL 或 PG 专有查询时必须通过真 PG 空库/升级验证。

### 7.5 客户端安全加固、版本强控与灾备策略
- **Electron 安全基线**：保持 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`，配置严格 `CSP`（禁止任意外链脚本），主进程拦截未授权 `will-navigate` 与 `setWindowOpenHandler`。
- **最低版本强制升级**：后端暴露客户端版本清单接口（`latest_version` / `min_version`），低于 `min_version` 的旧版 Desktop/App 强制提示升级，后端不背历史兼容代码债。
- **迁移与灾备红线**：严禁修改已发布的 Goose 迁移文件（只允许向前追加）；`deploy/` 提供一键 PostgreSQL + 卷宗文件备份与恢复校验脚本，私有化升级前必先备份。

---

## 8. 代码整洁、提交与质量门禁

1. **干净代码准则**：
   - 保持函数短小单一、命名准确直白；严禁复制粘贴大段相似逻辑（超过 2 处复用的通用能力下沉至 `pkg/`、`lib/` 或共享组件）。
   - 不为假设的未来需求提前写冗余抽象或死代码；废弃代码直接删除，不留大段注释尸体。
   - 文件严格按职责归位，**禁止把所有杂项都往 `utils/` 里塞**。
2. **提交前必过门禁**（改哪一端，必须跑通对应门禁再提交）：
   - `backend/`：`go test ./...`、`go vet ./...`、`go build ./cmd/server`（改迁移/PG 专有 SQL 时跑真 PG 迁移测试）；
   - `web/`：`npm run typecheck`、`npm run lint`、`npm run build`；
   - `desktop/`：`npm run typecheck`、`npm run lint`、`npm run build`；
   - `app/`：`dart analyze`、`flutter test`；
   - `miniprogram/`：`npm run check:i18n`、`npm run test`、`npm run lint`、`npm run typecheck`。
3. **Git 与安全红线**：
   - 提交说明遵循 Conventional Commits（`feat(scope): ...` / `fix(scope): ...` / `docs: ...` / `refactor(scope): ...` / `chore: ...`），标题书面语、简明扼要。
   - **严禁将真实 API Key、数据库密码、JWT Secret、客户真实数据提交进仓库**；真凭据仅存于未入库的 `.env.*` 或环境变量。
