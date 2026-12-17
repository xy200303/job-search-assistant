# 求职对话 v1

## 在线简历（开发期破坏性变更，迁移 00011）

Web 仅保留 `/resume`。`GET /api/v1/career/profile` 返回当前租户本人唯一在线简历，包含 `revision`、`has_photo`、`details`、教育和求职偏好。`PUT` 发送完整 `details` 与读取到的 `revision`（初次为 0），成功递增，过期返回 409，不自动覆盖。`details` 包含 name、phone、email、city、target、summary、skills、awards、work、projects、social。经历最多各 30 条，社交最多 20 条。小程序保存偏好时一并提交完整档案。

`photo` 省略表示保持，空字符串表示移除，否则为不带前缀的 base64 JPEG/PNG（2 MiB、800 万像素以内）。后端重编码，`GET /api/v1/career/profile/photo` 本人鉴权读取，禁止缓存。不得指定用户、外部 URL 或文件编号。

上传解析返回 `structured.draft`。另可对本人版本 `POST /api/v1/career/resumes/:id/extract`，需读取简历与调用助手权限、单次 `consent: true`，正文最多 12000 字符。提取模型无工具，手机号与邮箱由本地补充；非空字段须为原文片段。两条路径只返回候选，Web 保留已有字段，用户核对后保存档案；不改写来源文件版本或技能确认状态。

追问沿用最近 8 条消息里最后一组由后端生成的岗位卡片。以查询时顺序从 1 计数，空结果覆盖此前检索；没有卡片时不补造岗位。授权后将本轮问题和这组历史快照作为不可信资料发送，历史结果不代表岗位仍开放，不重复生成卡片。

助手消息可带 `job_search: {version,query,has_more,results}`。`results` 每项仅包含字符串 `id,title,company,salary,cities,education,industry`，空字段表示未注明。岗位按查询时发布快照的原始顺序展示，标题包含匹配，不代表个性化排名；第六项命中才设置 `has_more`。无命中返回空数组，未调用工具时不返回 `job_search`。卡片由后端生成，不接受模型输出的卡片或外链。历史记录显示当时版本，不代表仍在招聘。无需变更现有消息 JSONB 列。

对话发送：Web 和小程序在输入框下说明本次消息与近期上下文会交给云端模型。用户点击发送或在 Web 对话框按 Enter 时，仅为该次 POST 传 `consent: true`，不另设勾选框、不保存长期授权。输入、回读及同步不触发发送。简历诊断和改写的独立授权不变。

跨端冲突：`err.career.chat_conflict` 时重新读取当前会话，不自动重发。保留尚未发送的本地输入，用户核对后可主动再次发送。读取失败允许只重试同步；`err.career.not_found` 时清除已显示的失效会话及标识，先显式选择以草稿新建，再主动发送。不把草稿存入 URL 或本地持久化存储。

前缀 `/api/v1/career/chats`，登录态与 `career.coach.invoke` 必需。身份只取自登录会话。沿用成功信封及 `{code,err_key,params,message}` 错误结构。

所有返回完整消息的操作（GET 详情、POST、PUT、PATCH）还需 `career.job.read`，否则在读取正文或调用模型前返回 403。仅保留 `career.coach.invoke` 时仍可查看本人标题列表与删除本人会话，不返回消息或岗位卡片。

- GET 集合按更新时间倒序返回摘要数组（id、title、revision、updated_at），page 从 1 开始，每页 30 条。GET `/:id` 返回摘要和 messages（role、content）。
- POST 集合发送 `{id?,revision,text,consent}`，创建省略 id 且 revision=0，续聊携带已读版本。明确同意才会发送本轮及最近上下文。成功返回完整会话，失败不追加，版本冲突先重读。
- PUT 或 PATCH `/:id` 传 `{title}`（1–80 字），DELETE `/:id` 永久删除会话。跨用户、跨租户、已删除均返回 404。客户端不能设置角色或工具结果。
- POST 另需 `career.job.read`；最多 50 轮，每次最多 4000 字，附最近 8 条消息，每条截取 1200 字。只允许一次 search_jobs 查询，限制 40 字标题关键词和 5 条已发布记录，禁止递归调用。并发修改以 revision 控制，发生冲突不覆盖，但上游可能已经计费。
