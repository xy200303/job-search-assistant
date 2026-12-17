# App 01：移动端技术架构与 Flutter 落地方案

> 最终选定技术栈：**Flutter（Dart + Riverpod）**（借鉴 [`ccch1mneyyy/dsh-Go`](https://github.com/ccch1mneyyy/dsh-go) 的清晰分层与 Agent 原生交互体验）
>
> 架构红利：在 **「单云端编排（Go/Eino） + 桌面端反向本地工具执行器」** 下，Flutter App 彻底摆脱手机内嵌 Linux 容器、P2P 打洞和双引擎同步负担——**95% 以上为纯 Dart 业务代码**，只对接唯一一个 Go 云端后台，即可 7×24 全功能运行，并在电脑开机时无缝调用电脑本机文件与本地工具。

---

## 1. 借鉴 `dsh-Go` 的精简工程架构

对比 `dsh-Go` 的目录与分层思想，砍掉手机本机 PRoot/Node 运行时与无障碍控屏（`PhoneRunner`），保留最精华的 **纯 Dart 协议包 + Riverpod 状态层 + 120fps 原生 Agent 对话 UI**：

```mermaid
flowchart TB
    subgraph FlutterApp["Flutter App (Android / iOS / HarmonyOS)"]
        subgraph UI["表现层（app/lib/ui/ · 对标 dsh-Go）"]
            Chat["HomeShell 对话主舞台（120fps 流式 Markdown / 单行折叠工具条 / 打断插话）"]
            Modules["左侧抽屉 5 模块（新建项目 / 助理连微信 / 连接器 / 定时任务 / 卷宗库）"]
            Confirm["居中写操作确认弹窗（confirm_ticket 签名回执）"]
        end

        subgraph State["状态层（Riverpod）"]
            SessionNotifier["会话与流式条目状态机（按 item_id 幂等 upsert）"]
            PresenceNotifier["绑定电脑在线状态（💻在线 / ⚪离线）"]
            EventNotifier["主动事件与未读审批角标"]
        end

        subgraph SDK["纯 Dart 协议层（packages/hub_client/）"]
            RestClient["Dio HTTPS 客户端（JWT 刷新 / 预签名直传 / 历史分页）"]
            WsClient["单一 WSS 长连引擎（OpenAI Responses 流 + stream_id 断线续传）"]
            AudioStream["实时语音 PCM 采集推流（对接 Go speech_realtime）"]
        end

        NativeGlue["极轻原生桥接（标准 pub 插件）<br/>系统推送(Push) / 相机选图 / 文档原生预览与分享微信"]
    end

    UI <--> State
    State <--> SDK
    UI <--> NativeGlue

    SDK <-->|"HTTPS + 1条 WSS"| CloudGo["Go 云端中台（唯一编排大脑 + 主动事件网关 + 反向本地工具桥接）"]
```

---

## 2. 建议 Flutter 工程目录结构（对标 `dsh-Go` 清洁分层）

```text
app/
├── pubspec.yaml                    # Flutter 宿主工程依赖
├── packages/
│   └── hub_client/                 # 纯 Dart 协议客户端包（零 Flutter UI 依赖，可独立跑全量单测！）
│       ├── lib/
│       │   ├── models/             # OpenAI Responses 事件模型 / Event Envelope / ConfirmTicket / DevicePresence
│       │   ├── rest/               # 鉴权、会话历史、主动事件、物业测算、预签名直传 API
│       │   ├── stream/             # WebSocket 连接池、心跳、指数退避重连、after_seq 增量补拉
│       │   └── voice/              # 实时语音转写 WS 协议封装（对接 Go speech_realtime）
│       └── test/                   # 协议解析、乱序去重、断线续传单元测试
├── l10n.yaml                       # Flutter 官方 gen-l10n 配置
├── lib/
│   ├── l10n/
│   │   ├── app_zh.arb              # 简体中文国际化词库（默认）
│   │   └── app_en.arb              # 英文国际化词库
│   ├── main.dart                   # 启动初始化、ProviderScope 根节点
│   ├── app.dart                    # MaterialApp、主题 Token（亮/暗色）、localizationsDelegates、GoRouter
│   ├── features/
│   │   ├── auth/                   # 登录、企业/租户信息、Token 安全存储（flutter_secure_storage）
│   │   ├── chat/
│   │   │   ├── state/              # Riverpod Notifier：entries 时间线、打字机节流、排队插话
│   │   │   └── widgets/
│   │   │       ├── timeline_list.dart      # 回合块倒序贴底列表（reverse: true，防内容撑高跳屏）
│   │   │       ├── reasoning_tile.dart     # 思考过程实时秒表与折叠条
│   │   │       ├── tool_call_card.dart     # 区分 ☁️远程MCP 与 💻电脑本机工具 + 批处理进度条
│   │   │       ├── markdown_view.dart      # 流式 Markdown + 横向滚动宽表格 + 代码块复制
│   │   │       ├── file_delivery_card.dart # PDF/XLSX 预览与一键转发微信
│   │   │       ├── confirm_dialog.dart     # 居中写操作安全确认弹窗
│   │   │       └── composer_bar.dart       # 输入框、按住说话录音条、选图、中途打断按钮
│   │   ├── assistant/              # 助理微信连接状态与推送偏好
│   │   ├── connectors/             # 外部老系统连接器与绑定电脑状态查看
│   │   ├── scheduler/              # 定时任务列表与开关管理
│   │   ├── dossier/                # 卷宗库（Agent 生成的全部报告/PPT/Word/Excel 预览与转发微信）
│   │   └── settings/               # 扫码绑定电脑、语言/外观/大字模式、企业额度
│   └── core/
│       ├── push/                   # 离线系统推送（厂商通道 / APNs）与点击深链路由
│       └── theme/                  # 统一视觉 Token 与排版规范
└── android/ & ios/                 # 极简原生配置（仅权限声明、推送初始化与签名，极少手写原生代码）
```

---

## 3. 五大关键工程实现细节

### 3.1 统一 OpenAI Responses 流与 120fps 顺滑滚动
- **回合块倒序列表**：`ListView.builder(reverse: true)` 按「回合（Turn）」逆序排列，每个回合内部正序渲染 `用户消息 → 思考过程 → 工具卡片 → 最终正文 → 交付文件卡`。流式输出撑高正文时自动向上生长，视角纹丝不动；用户主动上翻看历史时自动解除贴底，提供「回到底部」浮标。
- **帧率节流缓冲**：高频 `*_text.delta` 不在每收到一个 token 就全量重建 Markdown 树，而是按 33ms~50ms 节流合批刷新，确保长表格流式输出依然保持 60~120fps。
- **按 `item_id` 幂等更新**：严格对齐 `aether-pm-system` 12 号方案，流式事件按 `item_id` upsert，避免断线续传补拉时出现重复工具行或重复气泡。

### 3.2 弱网断线续传与中途插话（借鉴 `dsh-Go`）
- 手机进电梯、切 Wi-Fi/5G 导致 WSS 断开后，`WsClient` 自动指数退避重连，并携带当前活跃回合的 `stream_id + last_sequence_number` 拉取缺失增量，**不断字、不重跑模型、不重复扣费**。
- 输出过程中输入框不锁死，点击「停止」立即发 `response.cancel`（若云端正在反调电脑批量解析，也会级联取消电脑任务）；也可直接发补充指令进入排队/插话。

### 3.3 无感展示电脑状态（不再折腾用户切模式）
- 顶栏仅保留一个克制的状态胶囊：
  - 电脑开机连上时：`🟢 办公室电脑在线（可调本机文件）`
  - 电脑关机离线时：`☁️ 云端模式（全部老系统与测算正常可用）`
- 用户完全不用思考「我现在该选什么模式」——问老系统、做物业测算永远秒回；想调电脑里的检测文档时，电脑在线自动调用、电脑关机优雅提示。

### 3.4 实时语音转写与大文件预签名直传
- **语音输入**：使用 Flutter `record` 插件采集 16kHz PCM 音频流，通过 WS 直推 Go 后台的 `speech_realtime` 端点，边说边出字，松手即发送。
- **图片上传**：先调 Go 后台取对象存储预签名 PUT 地址，客户端直传完成后仅把 `file_id` 写入用户消息，字节不压垮业务后端。
- **报告交付与分享**：点击 `file_delivery_card` 下载缓存至临时目录后，调用系统预览或 `share_plus` 一键转发至微信/企业微信群。

### 3.5 核心 pub 生态选型与最新锁定版本（2026-11）

| 能力 | 推荐 Flutter 最新依赖（Flutter 3.50.1 / Dart 3.14.0） | 说明 |
|---|---|---|
| 状态管理与路由 | `flutter_riverpod ^3.5.0` + `go_router ^18.1.4` | 对标 `dsh-Go`，可测试性与声明式组合极佳 |
| 网络与长连 | `dio ^5.11.1` + `web_socket_channel ^3.0.3` | 封装在纯 Dart `packages/hub_client` 内 |
| 流式 Markdown & 表格 | `gpt_markdown ^1.4.1`（定制宽表格横向滚动） | 专为大模型流式输出优化，支持代码块与表格 |
| 物业测算图表 | `fl_chart ^1.3.1` | 纯 Flutter 高帧率饼图/柱状图/盈亏折线图 |
| 录音/选图/分享/安全存储 | `record ^7.2.0` + `image_picker ^1.2.4` + `share_plus ^13.3.1` + `flutter_secure_storage ^11.2.0` | 成熟稳定，Android/iOS 开箱即用 |
| 离线推送 | 国内聚合推送 SDK（如极光/个推 Flutter 插件）+ APNs | 仅针对 `critical` 主动告警与高危待审批单推送 |
