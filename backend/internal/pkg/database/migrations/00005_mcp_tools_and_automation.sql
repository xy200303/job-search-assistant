-- +goose Up

-- 1. 外部 MCP 连接器持久化真实发现的工具契约清单（JSON-RPC tools/list 结果）
ALTER TABLE mcp_servers
    ADD COLUMN IF NOT EXISTS discovered_tools_json JSONB NOT NULL DEFAULT '[]';

-- 2. 定时任务运行记录补充 AI 研判摘要字段
ALTER TABLE scheduled_task_runs
    ADD COLUMN IF NOT EXISTS summary_text TEXT NOT NULL DEFAULT '';
