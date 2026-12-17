# Web 01：Web 管理后台与网页版对话端技术方案

> 核心定位：**登录后一站式进入「网页版对话工作台 + 多租户侧边栏管理控制台」**，实现 **Web 浏览器 / Electron 桌面端 / Flutter 手机端三端统一账号、统一会话状态、统一事件流与统一 i18n 国际化**。
>
> UI 技术栈定版：**React `19.3.1` + Vite `8.4.0` + TypeScript `7.0.2` + 新版 Ant Design `6.7.2` + Ant Design X（`@ant-design/x 2.10.0` + `@ant-design/x-markdown 2.10.0`）+ `@ant-design/icons 6.3.4` + ProComponents `2.8.10` + ECharts `6.1.0` + Zustand `5.1.0` + `i18next 27.2.9` / `react-i18next 18.0.3`**。

---

## 1. 为什么针对传统物业甲方敲定新版 Ant Design 6 + Ant Design X？

面对城投集团、传统物业公司这类偏稳重务实的 B 端/国企甲方，UI 设计语言必须兼顾 **「管理后台的权威规范感」** 与 **「AI 对话的流畅专业感」**：

| 维度 | **✅ 最终定版：React 19 + 新版 Ant Design 6 + Ant Design X 2 + ProComponents** | 不选 `shadcn` 的原因 | 对比 Vue 3 + Element Plus / TDesign |
|---|---|---|---|
| **传统物业/国企甲方接受度** | **最高**。品牌蓝主色（`#2B5AED`）、边界清晰的查询表、日期范围选择器、组织树、可拖拽调宽抽屉与弹窗，甲方信息部与管理层一眼认可为成熟企业级系统；且 **Ant Design 6 默认纯 CSS Variables + 原生支持 React 19（免 v5 补丁）**，性能与主题切换极其轻快 | `shadcn` 偏极客黑白极简风，传统物业甲方容易觉得「太素、像开发工具/半成品」 | 同样具备高接受度，但会与 Electron 桌面端（React 19）产生框架割裂 |
| **AI 对话区原生能力** | **官方原生最强**：`@ant-design/x` v2 提供面向企业 AI 的 `Bubble`、`ThoughtChain`（思考与多步工具调用链）、`Sender`（语音/附件/打断）、`Conversations`、`Prompts`，配合 `@ant-design/x-markdown` 高性能流式渲染 | 需自行拼装多套零散社区组件 | Vue 生态下社区 `vue-element-plus-x` 成熟度略逊于官方 `@ant-design/x` |
| **与 Desktop 的代码复用** | **100% 同技术栈！** Desktop 同步采用新版 Ant Design 6 + Ant Design X 2，网页对话区、工具链、居中确认弹窗、物业测算面板与 `zh/en` 词库彻底统一，零重复造轮子 | — | 0% 组件复用，需维护 React + Vue 两套前端 |
| **后台 CRUD 研发效率** | `@ant-design/pro-components`（`ProLayout` + `ProTable` + `DrawerForm`）天然契合多租户、模型池、计费账单、审计日志等企业级列表与筛选页，研发速度极快 | 手写大量表格筛选、分页、表单联动耗时 | 效率相近 |

---

## 2. 三端统一（Web / Desktop / App）核心机制

加入网页版对话区后，三端在架构上形成完全平等的**「三端共享同一云端大脑」**格局：

| 能力 | Web 浏览器端 | Electron 桌面端 | Flutter 手机端 |
|---|---|---|---|
| **登录与用户体系** | 必须登录后使用（复用《以太云》JWT + Redis 会话），支持多租户识别 | 同一套登录接口与账号体系 | 同一套登录接口与账号体系 |
| **会话状态同步** | 与 Desktop / App **100% 实时共享**同一份 `agent_sessions` 与 `agent_messages` | 实时同步 | 实时同步 |
| **流式协议与断线续传** | 单条 WSS 消费 OpenAI Responses 事件流 + `stream_id / after_seq` 续传 | 同一套协议 | 同一套协议 |
| **主动事件与写确认** | 支持接收预警卡片与弹出居中 Ant Design `Modal` 写确认（任意端确认即全局同步关闭） | 同步 | 同步 + 系统 Push |
| **反向调用本机电脑文件** | **同样支持！** 只要用户的 Desktop 电脑在线，在浏览器网页版聊天也能一句话调用自己电脑的 `pc_*` 本地文档工具 | 原生承载本机工具执行器 | 支持调用在线电脑的 `pc_*` 工具 |
| **独有主战场** | **多租户/平台管理后台 + 零安装浏览器随时开聊** | **本机海量 PDF/Excel 算力卸载 + 拖入文件夹 + 本地 `stdio` MCP** | **随身语音/拍照 + 离线强推送 + 老板随时查数审批** |

### 跨端实时会话与单端口托管
- **多端实时同步**：Go 后端的 `StreamRegistry` 按 `(tenant_id, user_id, session_id)` 广播事件——一端发问或点击「确认执行 / 停止」，其余在线终端同步刷新，绝不出现重复提交。
- **单端口零运维托管**：生产环境沿用 `物业管理平台` 经验，Web 构建产物（`web/dist`）直接由 Go 后端经 `SPA_DIST_PATH` 单端口托管（`/` 进 Web 工作台与后台，`/api` 走后端接口）。

---

## 3. 双空间路由设计与多租户权限体系

采用 **「前台极简对话工作台（`/`） + 后台侧边栏控制台（`/admin/*`）」双空间分离路由**，严格沿用 `物业管理平台` 成熟的权限工程范式（**路由是代码资产，`sys_menu` 仅作权限点字典**，服务端不下发菜单树）：

1. **前台空间（`/` · 极简对齐 WorkBuddy 五模块）**：
   - 未登录访问 `/` 展示极简对话首页（含 `[登录]` 与 `[下载桌面端]` 入口），**任何发送消息或点击功能入口均拦截弹出统一登录框**（确保必须登录后方可使用）；
   - 登录后默认停留在 `/` 对话工作台，左侧边栏仅保留五个核心模块：**新建项目、助理（连微信）、连接器（MCP + 主动事件）、定时任务、卷宗库** + 三端同步的「最近」会话列表；
   - **左下角账号区点击向上弹出结构化卡片**：显示版本与企业余额、获取桌面端/App、设置、外观、Language、退出登录；**仅具备管理权限点的账号才显示「🛡️ 进入管理后台」主按钮**。
2. **后台空间（`/admin/*` · Ant Design 6 `ProLayout` 标准企业后台）**：
   - 从左下角菜单点击「🛡️ 进入管理后台」进入，左上角提供「← 返回工作台」按钮；
   - 前端在 `src/router/adminMenus.ts` 静态定义标准企业级侧边栏菜单，按用户权限点与部署模式（`deployment_mode: saas | standalone`）自动过滤：
     - **概览看板**（`/admin/dashboard`）
     - **模型与连接**：`模型配置` / `连接器管理` / `事件规则` / `终端设备`
     - **计费中心**：`用量统计` / `账单流水`
     - **系统管理**：`组织架构` / `岗位管理` / `用户列表` / `角色管理` / `日志管理`
     - **平台管理（仅 SaaS 超管）**：`租户列表` / `接入点与定价` / `系统配置` / `字典管理`（`standalone` 私有化部署模式自动隐藏「租户列表」）。

---

## 4. 国际化（`i18n`）与 Ant Design 多语言联动

- 业务文案采用 **`i18next` + `react-i18next`**（`src/i18n/locales/{zh,en}.json`），与 Desktop 共享同一套键名约定；
- 组件库自身文案通过 Ant Design 6 `<ConfigProvider locale={zhCN | enUS}>` 同步切换（日期选择器、分页、表格空态、弹窗按钮自动跟随中/英文）；
- 语言偏好保存在后端 `users.locale` 与本地缓存，Web / Desktop / App 三端登录自动同步。

---

## 5. 建议 `web/` 工程目录结构

```text
web/
├── index.html
├── vite.config.ts                  # /api 与 /api/v1/ws 代理至 Go 后端 + antd/echarts/x-markdown 拆包
├── tsconfig.json
├── package.json
└── src/
    ├── main.tsx
    ├── App.tsx                     # <ConfigProvider theme={...} locale={...}> + <App> 根节点
    ├── index.css                   # 全局排版与企业蓝主题微调样式
    ├── theme/
    │   └── antdTheme.ts            # Ant Design 6 纯 CSS 变量主题 Token（亮/暗色 algorithm + #2B5AED 品牌定制）
    ├── i18n/
    │   ├── index.ts                # i18next 初始化 + 联动 antd zhCN / enUS
    │   └── locales/
    │       ├── zh.json
    │       └── en.json
    ├── api/                        # 唯一传输出口 client.ts（JWT 刷新 / err_key 国际化映射 / WSS）
    │   ├── client.ts
    │   ├── auth.ts
    │   ├── chat.ts
    │   ├── platform/               # 平台超管域（tenants / endpoints / models / billing）
    │   └── tenant/                 # 租户管理域（org / users / roles / mcp / events / devices / audit）
    ├── router/
    │   └── navigation.ts           # 静态路由 + 权限点映射（与后端 opregistry 对齐）
    ├── components/
    │   ├── chat/                   # 基于 @ant-design/x 的网页对话组件（与 Desktop 100% 同构）
    │   │   ├── ChatWorkspace.tsx   # Conversations + Bubble.List + ThoughtChain + Sender
    │   │   ├── MarkdownView.tsx    # @ant-design/x-markdown 流式渲染 + 横向滚动表格
    │   │   ├── ConfirmModal.tsx    # 居中防误触写操作确认 Modal
    │   │   └── FileDeliveryCard.tsx
    │   ├── charts/
    │   │   └── EChart.tsx          # ECharts 6 统一企业蓝主题封装
    │   └── layout/                 # ProLayout 侧边栏外壳 / 顶栏状态灯 / 语言与亮暗切换
    ├── pages/
    │   ├── login/                  # 企业级登录页（支持多租户选择 / 私有化直登）
    │   ├── chat/                   # 网页版对话主工作台（含事件收件箱与物业测算）
    │   ├── dashboard/              # 运营/企业总览看板（StatisticCard + ECharts 趋势与排行）
    │   ├── platform/               # 租户管理 / 上游 AI 接入点与定价池 / 平台财务充值
    │   └── tenant/                 # 组织员工 / 岗位权限 / 模型分配 / 老系统MCP / 主动事件 / 电脑设备 / 审计日志
    └── stores/                     # Zustand 5（authStore / chatStore / wsStore）
```
