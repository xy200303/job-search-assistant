# 求职智能助手

Web 和微信小程序共用权限、简历和会话服务。管理端保留角色、模型、用量和审计管理。对话通过 `POST /api/v1/responses` 流式返回，简历和职业星图使用独立的[业务接口](contracts/openapi/openapi.yaml)。

## 求职工具

- `search_jobs` 按岗位、公司、城市或职业编号检索，每次最多五条。
- `match_occupations` 按发布词典计算用户技能对职业要求的加权覆盖率。结果只反映技能覆盖，不代表录取概率。
- `related_occupations` 查询职业网络中的相邻节点。
- `generate_resume` 将结构化内容写入「我的简历」待确认草稿。传入 `original_path` 时，工具核对当前会话附件，从个人沙箱读取原件并归档到文件服务。仅上传到聊天的文件仍为临时附件。
- `list_resumes` 和 `get_resume` 按当前租户和登录用户读取简历。Web 从账号菜单进入，小程序从会话侧栏进入。可按岗位新建多份简历，核对草稿后保存为新版本。编辑时若版本已变化，需重新打开后再保存。

用户通过附件菜单选择普通文件或简历。两者共用沙箱上传接口。模型需支持原生工具调用。沙箱命令默认自动执行，选择只读模式可以阻止写入。外部写操作继续使用原版权限和确认机制。

## 工程与数据

从[文档索引](docs/README.md)查看现行方案、研究材料与历史归档。工程约束见 [AGENTS.md](AGENTS.md)。

| 目录 | 用途 |
| --- | --- |
| `backend/` | Go 接口、权限、求职工具与职业网络查询 |
| `web/`、`miniprogram/` | Web 工作台及管理端、微信小程序 |
| [tools/data-pipeline/](tools/data-pipeline/README.md) | 离线处理招聘数据，生成岗位网络快照 |
| [contracts/](contracts/) | 跨端接口契约与测试样例 |
| `data/` | 本地原始数据、快照与上传文件，业务数据不提交 Git |
| `deploy/` | [Compose 配置](deploy/docker-compose.yml)、容器构建及备份恢复脚本 |
| `docs/` | 现行方案、研究材料和历史归档 |

`app/`、`desktop/` 是原工程只读基线，保留现有 CI 检查。当前简历读写由 Go 工具实现，运行时无需创建空的 `skills/` 目录。

## 简历与岗位数据

每份简历可独立设置 JPG 或 PNG 照片，保存后随版本保留。照片与账号头像、原始附件分开。点击「AI 美化」并同意后，应用仅把亮度分布、中心亮度和 RGB 均值交给租户模型，按返回的参数调整亮度、对比度、色温和暗部。预览不写入简历，采用后需保存。移除只影响新版本。

- 运行时从 `CAREER_SNAPSHOT_DIR` 读取已发布的岗位、词典、职业和网络文件。生产环境通过 `SNAPSHOT_VERSION` 选择目录，切换后重建应用容器。
- 新版只使用原生 Agent 会话。历史数据库脚本保留原编号，旧求职表不再读写。迁移 00014 创建个人简历版本表，双端通过 `/api/v1/resumes` 读写。

## 职业网络存储

Web 岗位图谱在工作区内使用 Cosmos.gl 渲染，小程序使用原生组件。后端 `internal/module/career/` 下的 `resume/` 负责简历与照片，`network/` 负责快照和 Neo4j 读取，`algorithm/` 放图算法。开发时在 `backend/` 运行 `go build -o ./bin/ ./cmd/server ./cmd/graph`，可执行文件统一写入 `bin/`。

Neo4j 只保存发布快照的公共图数据。Go 的 `career/network.Reader` 提供指定版本、指定职业的原始邻边，排序和技能覆盖率留在 Go，聚类和权重计算留在离线流程。后续算法可直接使用 `network.Open` 的节点、完整边及流式岗位数据，不依赖 Cypher 或 GDS。岗位检索继续读取本地快照。

每个版本按 `version` 隔离。Job 通过 BELONGS_TO 连接 Occupation，通过 USES 连接 Skill。Occupation 通过 REQUIRES 记录技能频率，SIMILAR 保留相似度和各个因子，按无向边查询。图中不写学生资料。

在已有部署的环境文件中单独设置随机的 `CAREER_GRAPH_PASSWORD` 和 `CAREER_GRAPH_URL=http://neo4j:7474`，启用 `COMPOSE_PROFILES=graph`。仅使用内部网络。先备份环境文件、数据和数据库，确保 `SNAPSHOT_VERSION` 指向已发布目录，再执行以下操作。

```sh
docker compose -f deploy/docker-compose.yml --env-file .env.prod up -d --wait neo4j
docker compose -f deploy/docker-compose.yml --env-file .env.prod build hub
docker compose -f deploy/docker-compose.yml --env-file .env.prod run --rm --no-deps --entrypoint /app/graph hub import
docker compose -f deploy/docker-compose.yml --env-file .env.prod run --rm --no-deps --entrypoint /app/graph hub verify
docker compose -f deploy/docker-compose.yml --env-file .env.prod up -d --no-deps --wait hub
```

导入按每批 1000 条写入，可对同一快照重试。五个输入文件的摘要必须一致，变更时发布新版本。核对节点、各类边数量以及每个职业的邻接结果后再切换应用。切换回旧版本时改回原快照并重建 hub。连接失败、查询超时、版本未就绪时回退至同版快照。清空 `CAREER_GRAPH_URL` 并重建 hub 可停用图查询。Neo4j 卷丢失可用保留的发布快照重新导入。

## Docker 部署

在有 PostgreSQL 客户端的主机上运行 `sh deploy/scripts/backup.sh`。传入主机可访问的 `DATABASE_DSN` 和 `UPLOAD_LOCAL_DIR`，旧变量 `POSTGRES_DSN`、`STORAGE_LOCAL_DIR` 仍可用。省略文件目录时只备份数据库。脚本不自动加载环境文件，生产环境须另行保管环境文件和完整 `data/`。恢复前先在隔离环境核对备份和目标库，`sh deploy/scripts/restore.sh <备份目录>` 将替换库中对应对象并解压上传文件。

从仓库根目录执行以下命令。Compose 文件和 Dockerfile 放在 `deploy/`，环境文件和 `data/` 留在根目录。开发环境将命令中的 `.env.prod` 换为 `.env.dev`。

在仓库根目录运行。已有环境保留原 `.env.prod`，不要覆盖、重新生成密钥或修改项目名。首次部署从 `.env.example` 复制，文件权限设为 `600`。生产设置 `COMPOSE_PROJECT_NAME=job-search-assistant`、`HUB_IMAGE=job-search-assistant:prod`、`APP_ENV=production`、`APP_BASE_URL=https://job.etvec.cn`。为 `POSTGRES_PASSWORD`、`REDIS_PASSWORD`、`RUNBOX_API_KEY`、`JWT_SECRET`、`FILE_LINK_SECRET`、`CRYPTO_MASTER_KEY` 和 `ADMIN_PASSWORD` 分别生成独立的 32 字节随机十六进制串，并设置管理员手机号。

将处理后的岗位快照放入 `data/processed/<SNAPSHOT_VERSION>/`，确保容器用户 `10001:10001` 可读写 `data/processed`、`data/raw`、`data/storage`。数据和密钥不进入 Git 或镜像。开发全栈部署使用单独的工作目录、`.env.dev`、项目名、镜像标签及端口，避免共用 `data/`。原生开发的 DSN、服务地址和文件路径不用于容器内部。

```sh
docker compose -f deploy/docker-compose.yml --env-file .env.prod config --quiet
docker compose -f deploy/docker-compose.yml --env-file .env.prod up -d --build --wait
docker compose -f deploy/docker-compose.yml --env-file .env.prod ps
curl -fsS http://127.0.0.1:18086/readyz
```

1Panel 反代到 `http://127.0.0.1:18086`，开启 WebSocket。仅应用监听宿主机回环地址。更新前备份数据库、`data/` 和密钥，保持工作区干净后执行 `git pull --ff-only`，再运行上述命令。不要使用 `down -v`，它会删除持久卷。
