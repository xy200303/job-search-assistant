# 物业业务中枢智能体（Property Hub Agent）终版方案文档

> 本文档目录沉淀「物业业务中枢智能体」的商业定位、最终收敛的技术架构（**多租户 SaaS + 独立部署双模 · 单云端大脑 + 桌面端反向本地工具执行器 + Web/Desktop/App 三端统一对话与登录 + 全端 i18n 国际化**）、最终技术实现基线（数据库 DDL、API、三大实时协议），以及 **Web 后台、Desktop 桌面端、Flutter 移动端（参考 `dsh-Go`）** 的完整 UI 设计方案。
>
> **开发前必读工程宪法**：[../AGENTS.md](../AGENTS.md)（包含模块边界、安全多租户铁律、企业级表格/分页/性能规范与质量门禁）。

## 核心架构决策总览

| 架构模块 | 最终敲定方案 | 核心收益 |
|---|---|---|
| **后端形态（`backend/`）** | **Go 1.26 + Gin + GORM + Goose + PostgreSQL 18 + Redis 8 + Eino ADK + Casbin**；支持 **`DEPLOYMENT_MODE=saas \| standalone`** 双模 | 彻底砍掉垂直物业 CRUD（老系统全走 MCP），提纯为多租户 AI 中台与计费管理系统；继承《以太云》成熟的用户/权限/`opregistry`/AI 接入点底座，一套代码同时支撑多公司 SaaS 开号与甲方独立部署 |
| **三端统一编排架构** | **单云端大脑（Go Eino） + 桌面端反向本地工具执行器（WSS Reverse Tool Bridge）** | **Web / Desktop / App 三端必须登录、统一用户体系、实时共享同一份会话与写操作确认状态**；电脑开机时 `pc_*` 工具自动挂载进云端大脑，关机自动摘除，免除模式切换割裂 |
| **外部系统双协议边界** | **标准远程 MCP（拉取/执行） + 主动事件协议（推送/防风暴唤醒）** | 核心产品零耦合具体老系统，不以隔离内网为前提；既能按需查数干活，也能 7×24 接收外部异常主动研判并推手机/桌面/网页 |
| **Web 后台与网页对话（`web/`）** | **React 19.3 + Vite 8.4 + Ant Design 6.7 + Ant Design X 2.10 + ProComponents 2.8 + ECharts 6.1 + `i18next 27`** | 面向传统物业与城投甲方的权威企业蓝设计体系（新版 Ant Design 6 原生纯 CSS 变量 + 免补丁兼容 React 19，绝不采用偏极客的 `shadcn`），**与 Desktop 100% 同技术栈可直接复用对话、思考链、测算与 i18n 词库**；Go `SPA_DIST_PATH` 单端口托管 |
| **桌面端（`desktop/`）** | **Electron 45.5 + electron-vite 6.0 + React 19.3 + Ant Design 6.7 + Ant Design X 2.10 + `i18next 27`** | 严格对齐 [termpilot](file:///C:/Users/34834/Desktop/projectM/开源比赛/工具开发/termpilot) 目录与主/渲染共享 `i18n`、`node:sqlite` WAL 规范；与 Web 统一企业级视觉，承担本机海量 PDF/Excel 算力卸载与目录白名单护栏 |
| **移动端（`app/`）** | **Flutter 3.50（Dart 3.14 + Riverpod 3.5 + `gen-l10n`）**（UI 直接参考 `ccch1mneyyy/dsh-Go`） | `HomeShell` 对话主舞台 + 左右抽屉 + 平板 ≥840dp 分栏 + `Composer` 五态（语音/斜杠/插话排队）+ 单行折叠过程 + 原生业务卡片 |
| **微信小程序（`miniprogram/`）** | **原生微信小程序（TypeScript + `glass-easel` + Skyline）+ `tdesign-miniprogram >= 1.18` + `echarts-for-weixin`** | 微信/企微免安装轻量入口：零跨端框架转译、精准路径 `setData`、内置 `t-chat-*` 流式 AI 对话套、原生文档预览与一键转发微信群 |
| **全端国际化（`i18n`）** | 默认 `zh-CN` + `en-US`（`users.locale` 多端同步） | Desktop/Web 走 `i18next`（`locales/{zh,en}.json`），App 走 Flutter `gen-l10n`（ARB），小程序走 `i18n/locales/{zh,en}.json`，Go 后端返回结构化 `err_key` |

---

## 文档目录导航（全套 15 篇）

### 一、总体架构、后端、协议与最终技术基线
1. [01-商业定位与总体架构.md](./01-商业定位与总体架构.md) — 商业模式、与 `aether-pm-system` 协同、单云端大脑 + 反向本地工具总体拓扑。
2. [02-Agent编排模式深度对比.md](./02-Agent编排模式深度对比.md) — 为何收敛为「单云端编排 + 桌面端反向本地工具执行器」及三大工程护栏。
3. [03-云端中台后端方案.md](./03-云端中台后端方案.md) — **多租户 SaaS + 独立部署双模 Go 后端**：从《以太云》继承 vs 砍掉清单、权限防提权铁律、租户模型分配、计费与 `i18n` 错误码契约。
4. [04-外部系统接入协议-MCP与主动事件协议.md](./04-外部系统接入协议-MCP与主动事件协议.md) — 标准远程 MCP、主动事件协议（Webhook + 5 层防风暴唤醒）及 WSS 反向本地工具协议。
5. **[05-最终技术实现文档.md](./05-最终技术实现文档.md)** ★ — **研发落地基线**：对齐 `termpilot` 的工程根目录、全端 `i18n` 规范、PostgreSQL 18 多租户完整 DDL、REST API 契约、三大实时协议报文与分期交付计划。
6. **[06-计费与算力积分体系设计.md](./06-计费与算力积分体系设计.md)** ★ — **高精度计费与防漏洞方案**：算力积分口径、`shopspring/decimal` + `NUMERIC(20,6)`、供应商/模型双轨定价、BYOK 自带 Key、部门/员工月度限额，以及两阶段「预冻结-实扣」防流式打穿余额全套机制。
7. **[07-多租户权限角色岗位模型设计.md](./07-多租户权限角色岗位模型设计.md)** ★ — **标准企业 RBAC 权限模型**：组织树 + 岗位管理 + 一人多角色（功能权限点 + AI 模型/连接器读写授权）+ 外部老系统 MCP 签名身份透传 + 平台超管显式切租户与防提权五铁律。

### 二、Web 管理后台与网页对话端（`web/`）
6. **[web/01-Web后台与网页对话技术方案.md](./web/01-Web后台与网页对话技术方案.md)** ★ — 企业级前端技术栈选型（React 19 + 新版 Ant Design 6 + Ant Design X 2 + ProComponents）、三端统一登录/会话同步机制、静态菜单 RBAC 过滤与 `i18n`。
7. **[web/02-Web后台与网页对话UI设计方案.md](./web/02-Web后台与网页对话UI设计方案.md)** ★ — **极简双空间 UI 设计**：默认首页 `/` 严格对齐 WorkBuddy 五模块（**新建项目、助理[连微信]、连接器[MCP+事件]、定时任务、卷宗库**）+ 左下角浮层按权限展示「进入管理后台」，点击切入 `/admin/*` 完整 Ant Design 6 `ProLayout` 管理控制台。

### 三、桌面端方案与 UI 设计（`desktop/` · 对齐 `termpilot` & WorkBuddy）
8. [desktop/01-桌面端技术架构与反向本地工具执行器.md](./desktop/01-桌面端技术架构与反向本地工具执行器.md) — 对齐 `termpilot` 的四段式结构（`src/{main,preload,renderer,shared}`、`main/i18n.ts`、`main/ipc.ts`、`shared/locales/`、`node:sqlite` WAL）与反向工具执行器。
9. [desktop/02-桌面端核心场景与交互原型规划.md](./desktop/02-桌面端核心场景与交互原型规划.md) — 拖入海量检测档案 × 外部老系统连接器混调、定时任务与卷宗库归档。
10. **[desktop/03-桌面端UI设计方案.md](./desktop/03-桌面端UI设计方案.md)** ★ — 极简对齐 WorkBuddy 五模块（与 Web 首页 100% 同源，零过度设计），结合本机拖放授权、默认确认/仅只读权限切换与居中确认弹窗。

### 四、移动端方案与 UI 设计（`app/` · Flutter 参考 `dsh-Go`）
11. [app/01-移动端技术架构与Flutter落地方案.md](./app/01-移动端技术架构与Flutter落地方案.md) — Flutter + Riverpod 工程目录、纯 Dart `packages/hub_client`、`gen-l10n` 国际化、120fps OpenAI Responses 流与推荐 pub 生态。
12. [app/02-移动端核心场景与交互规划.md](./app/02-移动端核心场景与交互规划.md) — 7×24 查老系统与物业测算、主动预警弹窗审批、免切模式一句话调用电脑本机文件。
13. **[app/03-移动端UI设计方案-参考dsh-Go.md](./app/03-移动端UI设计方案-参考dsh-Go.md)** ★ — 完整映射 `dsh-Go` 的 `HomeShell`、左右抽屉、平板 ≥840dp 分栏、`Composer` 五态、单行折叠过程、原生业务卡片与视觉 Token。

### 五、微信小程序方案与 UI 设计（`miniprogram/` · 原生 TS + TDesign + Skyline）
14. **[miniprogram/01-微信小程序技术架构与原生落地方案.md](./miniprogram/01-微信小程序技术架构与原生落地方案.md)** ★ — 原生微信小程序（TypeScript + `glass-easel` + Skyline）与 `tdesign-miniprogram` AI Chat 套选型依据、目录分层、33~50ms 局部 `setData` 性能红线与原生预览转发闭环。
15. **[miniprogram/02-微信小程序UI与轻量化交互设计方案.md](./miniprogram/02-微信小程序UI与轻量化交互设计方案.md)** ★ — 对话主舞台 + 左侧极简 5 模块抽屉、底部单题单卡审批/提问交互、以及 TDesign CSS Variables 与 Web Ant Design 6 视觉对齐表。
