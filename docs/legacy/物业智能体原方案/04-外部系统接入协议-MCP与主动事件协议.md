# 04 外部连接器统一协议规范（MCP + 事件流协议）与反向本地工具桥

> 核心边界：**物业智能体核心产品本身不内置任何具体老系统的定制代码**。系统对外收敛为两套标准接入规范：
> 1. **统一外部连接器协议（Unified Connector Protocol = `MCP 工具面` + `事件流面`）**：外部开发只需对接同一套连接器定义，按业务需要灵活选择**只实现 MCP 工具**（如财务核算只读查询）、**只实现事件流推送**（如梯控/泵房 IoT 告警源），或**同时实现 MCP + 事件流**（如物业收费系统既推送收缴率下滑事件流，又暴露欠费穿透查询工具），在后台「Agent管理 → 连接器列表」一次注册即可全局生效；
> 2. **反向本地工具协议（云端 Agent → Desktop 电脑）**：电脑开机时向云端动态暴露本机白名单目录文件与解析算力。

---

## 1. 外部业务系统接入协议一：标准 MCP（Pull / Action）

客户的物业收费、用友/金蝶财务、人事、房屋检测等系统，在实施交付阶段由定制层包装为标准 **MCP Server（主流为远程 `Streamable HTTP` / SSE）**，在 Go 云端中台登记一次即可供全员在手机 App 与 Desktop 端 7×24 调用。

### 核心治理约定（核心产品内置，定制 MCP 零重复开发）
- **元工具检索（防工具爆炸）**：租户挂载的 MCP 工具总数超过 25 个时，Go 编排引擎自动启用 `search_tools` / `call_tool` 动态检索发现（沿用 `aether-pm-system` 12 号方案验证过的模式）。
- **读写分级与写操作确认**：定制 MCP 通过标准 Tool Annotations（`readOnlyHint: false` / `destructiveHint: true`）声明写属性；Go 引擎自动拦截、生成 `confirm_ticket_id` 并推送**手机/桌面居中确认弹窗**，人工点确认后才真正转发给 MCP 执行。
- **权限与审计**：Go 中台按角色过滤可见工具清单，每次调用完整写入 `tool_audit_logs`。

---

## 2. 外部业务系统接入协议二：主动事件协议（Hub Event Protocol v1）

解决「MCP 只能被动等用户提问」的缺口，让老系统与 IoT 设备能够**主动通知智能体研判并找人处理**。

### 2.1 接入方式
1. **云端 HTTP Webhook 推送（主力、语言无关）**：
   - 入口：`POST https://<hub-domain>/v1/events/ingest`
   - 鉴权头：`X-Event-Source-Id`、`X-Event-Timestamp`、`X-Event-Signature`（`HMAC-SHA256(secret, timestamp + "." + raw_body)`）、`Idempotency-Key`。
2. **MCP Notification 自动桥接**：远程 MCP Server 通过长连发出 `notifications/resources/updated` 或自定义 `notifications/hub.event` 时，云端 MCP Client 自动转译为标准事件入队。
3. **IoT / 队列桥接**：MQTT/MQ 告警经轻量 Bridge 转成标准 Webhook 推入统一入口，核心中台不耦合消息中间件。

### 2.2 标准事件信封（借鉴 CloudEvents 1.0）

```json
{
  "specversion": "1.0",
  "event_id": "evt_01JXYZ9A8B7C6D5E4F",
  "idempotency_key": "legacy-fee:arrears:P003:2026-11-27",
  "source": "legacy-fee-mcp",
  "type": "property.fee.arrears_alert",
  "occurred_at": "2026-11-27T15:30:00+08:00",
  "tenant_id": "t_wuhan_ct",
  "org_unit_id": "branch_wuchang",
  "severity": "warning",
  "delivery_hint": "agent_triage",
  "subject": {
    "entity_type": "project",
    "entity_id": "P003",
    "entity_name": "戎安华府"
  },
  "summary": "戎安华府11月物业费收缴率降至72.4%（低于80%阈值），新增大额欠费12户",
  "payload": {
    "collection_rate": 0.724,
    "threshold": 0.80,
    "new_overdue_count": 12,
    "total_overdue_yuan": 186400
  },
  "suggested_mcp_servers": ["legacy-fee-mcp", "legacy-finance-mcp"],
  "target_roles": ["gm", "project_manager"],
  "ttl_seconds": 86400
}
```

### 2.3 五层防风暴与 7×24 智能唤醒管道

```mermaid
flowchart LR
    Ext["外部系统 / 定制适配器"] -->|"Webhook / MCP Notify"| Ingest["1. HMAC验签 & Schema校验"]
    Ingest --> Dedup["2. Idempotency-Key幂等 & 60s窗口聚合"]
    Dedup --> Rules["3. 零Token规则路由<br/>(drop / notify_only / agent_triage)"]

    Rules -->|"notify_only"| DirectPush["直接推送预警卡片<br/>(零LLM消耗)"]
    Rules -->|"agent_triage / workflow"| Budget["4. 每日事件Token预算检查"]

    Budget -->|"预算充足"| Brain["Go 云端大脑 7×24 研判<br/>(调 suggested_mcp_servers 核实上下文)"]
    Budget -->|"超预算自动降级"| DirectPush

    Brain --> Deliver["5. 同步推送研判卡片 & 高危审批弹窗<br/>(Flutter App + 系统Push + Desktop收件箱)"]
```

五大治理红线：
1. **幂等与聚合**：同 `idempotency_key` 幂等返回；60 秒内同类风暴自动打包成一条 Batch Event 供 Agent 一次性分析。
2. **事件预算熔断**：超出租户「每日事件 Token 上限」时自动降级为 `notify_only` 纯卡片推送，既不丢告警也不刷爆账单。
3. **7×24 零电脑依赖**：全程在 Go 云端闭环研判，电脑全关机也不漏单。
4. **免打扰与晨报**：非 `critical` 事件夜间入静默队列，次日早 8:30 合并生成《昨日异常与待办晨报》。
5. **闭环回执**：用户在手机/桌面点击「确认处置」或「已知晓」后流转为 `resolved` 并记审计。

---

## 3. 委托登录与个人凭证保险箱协议（Connector Delegated Auth Protocol）

传统物业与城投甲方的存量业务系统（例如 **e品行 / 天问物业云** `http://47.108.84.12`、极致、思源、用友/金蝶 Web 版等）大多没有标准 OAuth2 / OpenAPI 开放授权，而是采用 **Web 账号密码登录** 或 **手机号短信验证码登录** 来颁发个人会话 Token / Cookie。为打通这一整类 HTTP 业务系统，平台锁定以下三大架构准则：

### 3.1 核心边界与安全铁律
1. **全程员工本人身份执行（严禁共用超级账号）**：
   - Agent 只是代替人完成工作。无论是**日常交互对话**，还是员工自己创建的**定时任务（Scheduler）**，一律使用**该员工本人在老系统里的账号权限**执行，天然继承老系统内的项目范围、数据行权限与操作审计留痕。
2. **「中枢集中加密保管 + 连接器 100% 无状态」职责切分**：
   - **云端中枢（Hub Credential Vault）**：唯一有状态保险箱。员工老系统账密采用 `AES-256-GCM` 加密落库于 `user_connector_credentials` 表（界面永不回显明文）；换取到的短期 `access_token` / `Cookie` 加密缓存于中枢 Redis。
   - **连接器（支持 `builtin` 系统内置与 `external` 外部独立部署）**：**100% 无状态、无数据库**，只负责翻译老系统的具体 HTTP 登录握手与业务接口。中枢每次调用连接器时实时注入员工通行证，连接器用完即弃。
3. **类 OIDC 统一授权面板（Consent & Login UI）**：
   - 连接器在清单中声明目标系统地址与支持的员工登录方式（`none` / `password` / `sms_otp` / `password_or_sms`）及权限说明（`scopes`）；
   - 前台工作台「连接器」模块与对话界面统一渲染**类 OIDC 双向握手授权弹窗**（展示 `物业智能体 ⇄ 目标系统`、目标系统 URL、内置/外接标识、授权范围与账密/短信双模表单），员工可随时查看绑定状态、修改密码或一键解绑销毁凭证。

### 3.2 无状态连接器标准委托鉴权接口

需个人登录的连接器（内置模块或外部 HTTP 服务）统一实现以下 4 个轻量接口，供 Go 云端中枢安全调度：

1. **连接器能力与鉴权清单声明**：`GET /connector/manifest`
   ```json
   {
     "code": "epinxing-connector",
     "source_type": "builtin",
     "target_system_url": "http://47.108.84.12",
     "user_auth_mode": "password_or_sms",
     "scopes": [
       "以您本人身份读取所辖项目收费台账、欠费账龄与客户档案",
       "代您发起报事跟进单与品质复检流程（写操作仍需单次票据确认）"
     ]
   }
   ```
2. **请求发送短信验证码（仅 `sms_otp` / `password_or_sms`）**：`POST /connector/auth/send-code`
   - 入参：`{ "phone": "13900136620" }` → 连接器调用老系统发码接口并返回 `{ "challenge_id": "ch_91a2", "ttl_sec": 60 }`。
3. **执行登录握手换取通行证**：`POST /connector/auth/login`
   - 入参：`{ "grant_type": "password" | "sms_otp", "account": "...", "secret": "..." }`
   - 返回：`{ "account_mask": "139****6620", "session_bundle": { "token": "...", "cookies": "..." }, "expires_in_sec": 604800 }`（由中枢加密写入 Redis/PG，连接器不落盘）。
4. **工具调用透明注入与自动续期**：
   - 中枢调用 MCP 工具时通过加密头 `X-Upstream-Session` 传入当前员工的 `session_bundle`；
   - 若上游返回 `401 Session Expired`：
     - **账密模式**：中枢自动从保险箱解密账密调用 `/connector/auth/login` 静默换新 Token 并重试，日常对话与凌晨定时任务全程无感；
     - **纯短信模式**：若老系统支持刷新则调 `POST /connector/auth/refresh` 续期；若强制重验短信，则标记凭证为 `expired`，在对话栏顶部或企微推送一键重验卡片，人工输入一次验证码即恢复。

---

## 4. 反向本地工具协议（WSS Reverse Tool Bridge：云端大脑 ↔ Desktop）

为了彻底省掉第二套本地 Agent 编排引擎，Desktop 不跑 LLM、不跑 Agent Loop，而是作为 Go 云端大脑的一个**反向远程 MCP / 工具执行节点**，通过单条加密 WSS 长连（`wss://<hub-domain>/v1/ws/desktop-bridge`）交互：

### 3.1 核心消息帧设计（JSON-RPC 2.0 风格，与 MCP 语义天然对齐）

1. **上线注册（Desktop → Cloud）**：
   ```json
   {
     "type": "bridge.register",
     "device_id": "dev_pc_001",
     "device_name": "张总的办公室电脑",
     "tools": [
       { "name": "pc_list_workspace_files", "read_only": true, "schema": { ... } },
       { "name": "pc_batch_extract_docs", "read_only": true, "schema": { ... } },
       { "name": "pc_excel_analyze", "read_only": true, "schema": { ... } },
       { "name": "pc_write_report_file", "read_only": false, "schema": { ... } }
     ]
   }
   ```
   云端收到后立即将该组 `pc_*` 工具动态注入对应用户的 Eino 工具箱，并向用户的 Flutter App 广播 `desktop.presence_changed (online)`。

2. **反向调用工具（Cloud → Desktop）**：
   ```json
   {
     "type": "tool.invoke",
     "call_id": "call_9a8b7c",
     "session_id": "sess_01",
     "tool_name": "pc_batch_extract_docs",
     "arguments": { "folder": "城投招投标/房屋检测", "filter": "高风险" },
     "confirm_ticket_id": null,
     "timeout_ms": 120000
   }
   ```

3. **进度上报与结果返回（Desktop → Cloud）**：
   - 耗时批处理期间，Desktop 可周期发送 `tool.progress`（如 `{"call_id":"call_9a8b7c","done":48,"total":120,"message":"已解析48/120份检测PDF"}`），云端实时透传给 App/Desktop 时间线展示流畅进度条！
   - 完成后发送 `tool.result`（**只回传几 KB 的结构化摘要 JSON**；若生成了交付 PDF/Excel，先通过预签名地址直传对象存储，在结果中仅附带 `delivered_file_ids: ["f_01..."]`）。

4. **下线与断连保护**：
   - 心跳超时（30s）或用户点击托盘「暂停本地授权」，云端立即摘除 `pc_*` 工具并终止在途挂起调用，确保会话永不卡死。
