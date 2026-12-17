# 物业业务中枢智能体（`aether-pm-hub`）

> 面向传统物业企业与集团（如城投系）的 **AI 业务中枢与多租户 SaaS 管理平台**（支持 `DEPLOYMENT_MODE=saas | standalone` 双模部署）。
>
> 核心理念：**不动老系统、零垂直物业 CRUD 侵入**——通过标准 **MCP 协议（拉取/执行）** 与 **主动事件协议（推送/触发）** 打通既有收费、财务、人事与房屋检测等传统系统，以单云端 Go/Eino 编排大脑统一驱动 **Web、Desktop（Electron）、App（Flutter）** 三端与 **微信助理**。

## 仓库目录规划

```text
aether-pm-hub/
├── AGENTS.md           # 工程宪法、模块边界、安全多租户与企业级性能规范（动代码前必读）
├── docs/               # 完整架构、协议、数据库基线、计费/权限与三端 UI 设计文档
├── contracts/          # 四端共享协议契约（OpenAPI 3.1 / 实时协议 JSON Schema / 黄金样本）
├── backend/            # Go 1.26 + Gin + GORM + Goose + PostgreSQL 18 + Redis 8 + Eino ADK
├── web/                # React 19 + Ant Design 6 + Ant Design X（前台 / + 管理后台 /admin/*）
├── desktop/            # Electron 45 + electron-vite 6 + Ant Design 6（反向本地工具执行器）
├── app/                # Flutter 3.50 + Riverpod（对标 dsh-Go 的原生 AI 客户端）
└── deploy/             # Docker Compose、反向代理与一键备份恢复脚本
```

## 文档入口

- **工程宪法**：[AGENTS.md](./AGENTS.md)
- **方案与 UI 设计总览**：[docs/README.md](./docs/README.md)
- **研发落地基线（DDL / API / 三大实时协议）**：[docs/05-最终技术实现文档.md](./docs/05-最终技术实现文档.md)
- **高精度算力积分与防打穿计费**：[docs/06-计费与算力积分体系设计.md](./docs/06-计费与算力积分体系设计.md)
- **多租户 RBAC 权限、角色与岗位模型**：[docs/07-多租户权限角色岗位模型设计.md](./docs/07-多租户权限角色岗位模型设计.md)
