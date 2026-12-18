# 数据分析服务

`tools/data-pipeline/` 负责招聘数据清洗、技能匹配、职业聚类、岗位技能网络构建，以及后续的简历文本解析和 Word 生成。它只产出计算结果和文件，不直接修改业务数据库。

## 环境

需要 Python 3.11 或更高版本。在 `tools/data-pipeline/` 目录执行：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
```

当前依赖包含 pandas、openpyxl、scikit-learn、pypdf、python-docx 和 pytest。

## 校验技能词典

```powershell
.\.venv\Scripts\resume-assistant-analytics.exe validate-lexicon
```

默认读取 `tools/data-pipeline/lexicon/skills_v1.json`，检查技能编号、名称和别名冲突，并输出技能数量与类别分布。当前词典是基于招聘数据整理的草稿版本；研究稿提到的教师词典没有随附。

## 构建岗位技能网络

```powershell
.\.venv\Scripts\resume-assistant-analytics.exe build-network --version jobs-2026.12-v2 --no-merge
```

当前交付快照是 `data/processed/jobs-2026.12-v2/`，输入是 `data/raw/职优越岗位_5万条.xlsx`。输出目录已存在时命令会拒绝覆盖，新版本应使用新的版本号目录。`jobs-2026.12-v1` 及更早的 `draft-*`、`tune-*` 目录是构建过程中的对照版本，后端当前指向 `v2`。

常用参数：

| 参数 | 默认值 | 含义 |
|---|---|---|
| `--seed` | 42 | 聚类随机种子 |
| `--candidate-clusters` | 650 | MiniBatchKMeans 候选簇数 |
| `--top-k` | 8 | 每个职业节点保留的相似邻居数 |
| `--title-weight` | 0.7 | 岗位名称 TF-IDF 权重 |
| `--skill-weight` | 0.3 | 技能向量权重 |
| `--title-min-df` | 2 | 标题字符 n-gram 的最小文档频率 |

参数和输入文件摘要都写入输出目录的 `manifest.json`，同一次构建可以在相同依赖版本和随机种子下复现。

## 输出文件

| 文件 | 内容 |
|---|---|
| `manifest.json` | 输入摘要、参数、版本、数据质量、网络指标和已知限制 |
| `skills.json` | 本次构建使用的技能词典副本 |
| `jobs.jsonl` | 规范化后的岗位、命中的技能和所属职业节点 |
| `occupations.json` | 职业节点、技能出现率、类别出现率、教育/公司类型/薪资摘要和度数 |
| `edges.json` | 职业节点之间的相似边及技能层、类别层、惩罚因子的分项 |

## 生成简历修订版 Word

```powershell
.\.venv\Scripts\resume-assistant-analytics.exe render-resume-docx --input resume.json --output resume.docx
```

输入 JSON 的 `sections` 保存简历各段文本，键包括 `header`、`education`、`experience`、`projects`、`skills`、`certifications`、`summary` 和 `other`。Go 后端的 Word 导出接口会先校验学生归属，再把当前选中版本的结构化段落交给这个命令生成附件。PDF 导出暂未接入。

## 方法口径

岗位名称做字符 1-3 元语法 TF-IDF，技能使用词典命中的二值向量。两者按 0.7 比 0.3 拼接后运行 MiniBatchKMeans。当前交付版本使用 `--no-merge`，不执行候选簇合并，避免链式合并产生过大的泛化簇；这是相对研究稿方法的主动取舍。

职业节点名称优先取出现稳定的干净岗位名称。广告式标题（如“急聘”“无责底薪”“包住宿”及带大量数字、分隔符的标题）不参与节点命名，节点改用技能或类别命名。该清理只影响命名和展示，不改变聚类特征或相似边。

职业之间的基础相似度为 `0.7 × 技能余弦 + 0.3 × 类别余弦`。学历、薪资和公司类型作为惩罚乘子，薪资区间先按计薪周期折算为月薪，再按 25% 到 75% 分位区间计算重叠比例。每个职业节点保留权重最高的 8 个邻居，并合并为无向边。

这些规则按教师研究稿的方法整理。研究稿没有附带它的技能词典、清洗映射和聚类结果，因此当前输出是新的草稿版本，不能直接当作研究稿结果的复现。

## 测试

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

测试使用小型合成数据，不依赖真实招聘表。
