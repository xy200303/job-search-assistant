package contract

// Unified Tool Specification & Catalog — Single Source of Truth for built-in, Runbox sandbox, MCP, and Desktop tools.

const (
	ToolSearchTools      = "search_tools"
	ToolCallTool         = "call_tool"
	ToolAskUser          = "assistant_ask_user"
	ToolSandboxExec      = "sandbox_exec"
	ToolSandboxList      = "sandbox_list_files"
	ToolSandboxRead      = "sandbox_read_file"
	ToolSandboxWrite     = "sandbox_write_file"
	ToolSendFile         = "assistant_send_file"
	ToolReadImage        = "assistant_read_image"
	ToolWebFetch         = "web_fetch"
	ToolSearchJobs       = "search_jobs"
	ToolMatch            = "match_occupations"
	ToolRelated          = "related_occupations"
	ToolResume           = "generate_resume"
	ToolListResumes      = "list_resumes"
	ToolGetResume        = "get_resume"
	ToolDossierList      = "dossier_list_files"
	ToolDossierRead      = "dossier_read_file"
	ToolConnectorList    = "connector_list_systems"
	ToolDesktopListDir   = "pc_list_dir"
	ToolDesktopExtract   = "pc_batch_extract_docs"
	ToolDesktopWriteXlsx = "pc_write_excel_report"
)

type ToolSpec struct {
	Code        string         `json:"code"`
	Title       string         `json:"title"`
	Domain      string         `json:"domain"`
	SourceKind  string         `json:"source_kind"` // cloud_calc | remote_mcp | desktop_local
	Description string         `json:"description"`
	ReadOnly    bool           `json:"read_only"`
	Confirm     bool           `json:"confirm"`
	Risk        string         `json:"risk"` // low | medium | high
	Effect      string         `json:"effect"`
	Perms       []string       `json:"perms"`
	InputSchema map[string]any `json:"input_schema"`
}

type ConfirmPrompt struct {
	TicketID    string         `json:"ticket_id"`
	TargetKind  string         `json:"target_kind"`
	TargetName  string         `json:"target_name"`
	ToolName    string         `json:"tool_name"`
	RiskLevel   string         `json:"risk_level"`
	Summary     string         `json:"summary"`
	ArgsPreview string         `json:"args_preview"`
	TimeoutSec  int            `json:"timeout_sec"`
	Arguments   map[string]any `json:"arguments,omitempty"`
}

type AskQuestionOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

type AskQuestionSpec struct {
	ID          string              `json:"id"`
	Question    string              `json:"question"`
	MultiSelect bool                `json:"multi_select"`
	Options     []AskQuestionOption `json:"options"`
}

type AskPrompt struct {
	AskID      string            `json:"ask_id"`
	Title      string            `json:"title"`
	Subtitle   string            `json:"subtitle,omitempty"`
	Questions  []AskQuestionSpec `json:"questions"`
	TimeoutSec int               `json:"timeout_sec"`
}

type DeliverableNotice struct {
	FileID    string `json:"file_id"`
	DossierID string `json:"dossier_id,omitempty"`
	Name      string `json:"name"`
	Ext       string `json:"ext"`
	SizeBytes int64  `json:"size_bytes"`
	SizeLabel string `json:"size_label"`
	SignedURL string `json:"signed_url"`
}

func BuiltinCatalog() []ToolSpec {
	return []ToolSpec{
		{
			Code:        ToolSearchTools,
			Title:       "检索可用工具",
			Domain:      "meta",
			SourceKind:  "cloud_calc",
			ReadOnly:    true,
			Description: "按关键词或业务域检索当前已授权可用的工具（含沙箱文件与代码工具、求职助手工具、外部老系统 MCP 连接器、在线本机桌面工具）。命中不超过 5 条或 detail=true 时直接附带完整入参 Schema，随后可用 call_tool 执行。",
			InputSchema: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"query":  map[string]any{"type": "string", "description": "搜索关键词，支持空格分词匹配工具名、中文标题或描述；留空则按域列出"},
					"domain": map[string]any{"type": "string", "description": "限定域：sandbox / career / connector / dossier / desktop / utility"},
					"detail": map[string]any{"type": "boolean", "description": "为 true 时始终返回完整 input_schema"},
					"limit":  map[string]any{"type": "integer", "description": "返回条数上限，默认 10"},
				},
			},
		},
		{
			Code:        ToolCallTool,
			Title:       "执行工具调用",
			Domain:      "meta",
			SourceKind:  "cloud_calc",
			ReadOnly:    false,
			Description: "执行通过 search_tools 检索到的任意工具：name 填写目标工具编码，arguments 填写该工具的 JSON 入参对象。权限校验、写操作确认与审计均按目标工具执行。",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"name"},
				"properties": map[string]any{
					"name":      map[string]any{"type": "string", "description": "目标工具编码，例如 search_jobs"},
					"arguments": map[string]any{"type": "object", "description": "传给目标工具的参数对象"},
				},
			},
		},
		{
			Code:        ToolAskUser,
			Title:       "向用户确认选项",
			Domain:      "meta",
			SourceKind:  "cloud_calc",
			ReadOnly:    true,
			Description: "当需求关键口径不明确（如统计周期、项目范围、处理方式）需用户拍板时，在输入框上方弹出结构化单选/多选卡片一次问清，避免连续多轮文字追问。",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"title", "questions"},
				"properties": map[string]any{
					"title": map[string]any{"type": "string", "description": "提问卡片标题"},
					"questions": map[string]any{
						"type":        "array",
						"description": "问题列表（1~3 题）",
						"items": map[string]any{
							"type":     "object",
							"required": []string{"id", "question", "options"},
							"properties": map[string]any{
								"id":           map[string]any{"type": "string", "description": "问题唯一键"},
								"question":     map[string]any{"type": "string", "description": "问题正文"},
								"multi_select": map[string]any{"type": "boolean", "description": "是否可多选"},
								"options": map[string]any{
									"type":        "array",
									"description": "候选项文本数组（2~5 项）",
									"items":       map[string]any{"type": "string"},
								},
							},
						},
					},
				},
			},
		},
		{
			Code:       ToolSandboxExec,
			Title:      "执行沙箱命令与脚本",
			Domain:     "sandbox",
			SourceKind: "cloud_calc",
			ReadOnly:   false,
			Perms:      []string{"workspace.chat.invoke"},
			Description: "在隔离的 Runbox 云端容器工作区中执行 Shell / Python3 / Node / LibreOffice(soffice) / pdftotext 命令。" +
				"用户上传的附件位于 `files/` 目录（如 `files/台账.xlsx`、`files/合同.pdf`）；" +
				"需要交付给用户下载或在线预览的生成物请写入 `out/` 目录（如 `out/汇总表.xlsx`、`out/分析报告.pdf`、`out/简报.md`），然后调用 `assistant_send_file` 发送给用户。",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"command"},
				"properties": map[string]any{
					"command":         map[string]any{"type": "string", "description": "在工作区根目录下执行的 shell 或 python3 命令"},
					"timeout_seconds": map[string]any{"type": "integer", "description": "超时秒数，默认 60，最大 300"},
				},
			},
		},
		{
			Code:        ToolSandboxList,
			Title:       "列出沙箱工作区文件",
			Domain:      "sandbox",
			SourceKind:  "cloud_calc",
			ReadOnly:    true,
			Perms:       []string{"workspace.chat.invoke"},
			Description: "列出当前用户在 Runbox 沙箱工作区指定目录（如 `.`、`files`、`out`）下的文件名、相对路径与字节大小。",
			InputSchema: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path": map[string]any{"type": "string", "description": "工作区相对目录路径，留空或 `.` 表示根目录，常用 `files` 或 `out`"},
				},
			},
		},
		{
			Code:        ToolSandboxRead,
			Title:       "读取沙箱文本文件",
			Domain:      "sandbox",
			SourceKind:  "cloud_calc",
			ReadOnly:    true,
			Perms:       []string{"workspace.chat.invoke"},
			Description: "直接读取沙箱工作区中的 UTF-8 文本文件（如 Markdown、CSV、JSON、TXT、Python 脚本），支持按行分页读取。",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"path"},
				"properties": map[string]any{
					"path":       map[string]any{"type": "string", "description": "工作区相对路径，如 `files/明细.csv` 或 `out/报告.md`"},
					"start_line": map[string]any{"type": "integer", "description": "起始行号（从 1 开始），默认 1"},
					"max_lines":  map[string]any{"type": "integer", "description": "最大读取行数，默认 200"},
				},
			},
		},
		{
			Code:        ToolSandboxWrite,
			Title:       "写入沙箱文件",
			Domain:      "sandbox",
			SourceKind:  "cloud_calc",
			ReadOnly:    false,
			Perms:       []string{"workspace.chat.invoke"},
			Description: "向沙箱工作区相对路径写入 UTF-8 文本内容（如生成 `out/研判简报.md`、`out/催缴清单.csv` 或 `scripts/calc.py`），自动创建父目录。若需交付给用户预览下载，写完后请调用 `assistant_send_file`。",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"path", "content"},
				"properties": map[string]any{
					"path":    map[string]any{"type": "string", "description": "工作区相对路径，如 `out/经营简报.md`"},
					"content": map[string]any{"type": "string", "description": "完整 UTF-8 文本内容"},
				},
			},
		},
		{
			Code:        ToolSendFile,
			Title:       "发送交付文件",
			Domain:      "sandbox",
			SourceKind:  "cloud_calc",
			ReadOnly:    true,
			Perms:       []string{"workspace.chat.invoke"},
			Description: "把沙箱工作区中的正式生成物（如 `out/测算表.xlsx`、`out/报告.pdf`、`out/简报.md`、`out/图表.png`）固化为可在线预览、可下载的文件卡片交付给用户（用户可在工作区一键归档至卷宗库）。",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"path"},
				"properties": map[string]any{
					"path": map[string]any{"type": "string", "description": "沙箱工作区相对路径，如 `out/汇总表.xlsx`"},
					"name": map[string]any{"type": "string", "description": "展示给用户的文件名（可选，默认取路径文件名）"},
				},
			},
		},
		{
			Code:        ToolReadImage,
			Title:       "读取图片多模态分析",
			Domain:      "sandbox",
			SourceKind:  "cloud_calc",
			ReadOnly:    true,
			Perms:       []string{"workspace.chat.invoke"},
			Description: "读取 PNG/JPEG/WEBP/GIF 图片（支持沙箱相对路径 `files/照片.jpg`、统一文件层 `file_id` 或 `http(s)` 地址）注入下一轮多模态上下文供模型直接看图分析（单轮最多 4 张、单张不超过 8MB）。",
			InputSchema: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path":    map[string]any{"type": "string", "description": "沙箱工作区相对路径，如 `files/现场照片.jpg` 或 `out/chart.png`"},
					"file_id": map[string]any{"type": "string", "description": "统一文件层 file_id（UUID）"},
					"url":     map[string]any{"type": "string", "description": "外部 http(s) 图片 URL"},
				},
			},
		},
		{
			Code:        ToolWebFetch,
			Title:       "抓取公开网页正文",
			Domain:      "utility",
			SourceKind:  "cloud_calc",
			ReadOnly:    true,
			Perms:       []string{"workspace.chat.invoke"},
			Description: "抓取外部公开 HTTP/HTTPS 网页、公告或在线文档的纯文本正文摘要（自动拦截内网地址防 SSRF）。",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"url"},
				"properties": map[string]any{
					"url": map[string]any{"type": "string", "description": "完整的 http:// 或 https:// 网址"},
				},
			},
		},
		{
			Code: ToolSearchJobs, Title: "查询已发布岗位", Domain: "career", SourceKind: "cloud_calc", ReadOnly: true, Perms: []string{"workspace.chat.invoke"},
			Description: "按岗位或公司关键词、城市、职业编号筛选当前发布的招聘数据，每页五条，按原顺序返回。query 和 occupation_id 至少提供一个。",
			InputSchema: map[string]any{"type": "object", "properties": map[string]any{
				"query":         map[string]any{"type": "string", "description": "岗位或公司关键词"},
				"city":          map[string]any{"type": "string", "description": "城市名"},
				"occupation_id": map[string]any{"type": "string", "description": "来自职业匹配或相邻职业工具的编号"},
				"offset":        map[string]any{"type": "integer", "description": "已查看条数，从 0 开始"},
			}},
		},
		{
			Code: ToolMatch, Title: "匹配职业方向", Domain: "career", SourceKind: "cloud_calc", ReadOnly: true, Perms: []string{"workspace.chat.invoke"},
			Description: "按用户已确认的技能，在发布词典中计算职业要求的加权覆盖率，返回命中和主要缺口。覆盖率不代表录取概率。",
			InputSchema: map[string]any{"type": "object", "required": []string{"skills"}, "properties": map[string]any{
				"skills": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
			}},
		},
		{
			Code: ToolRelated, Title: "查询相邻职业", Domain: "career", SourceKind: "cloud_calc", ReadOnly: true, Perms: []string{"workspace.chat.invoke"},
			Description: "查询发布的职业网络中与目标职业相近的其他方向。",
			InputSchema: map[string]any{"type": "object", "required": []string{"occupation_id"}, "properties": map[string]any{
				"occupation_id": map[string]any{"type": "string"},
			}},
		},
		{
			Code: ToolListResumes, Title: "列出我的简历", Domain: "career", SourceKind: "cloud_calc", ReadOnly: true, Perms: []string{"workspace.chat.invoke"},
			Description: "仅在用户要求使用本人简历时查找其简历名称、岗位和编号，每页 20 份。", InputSchema: map[string]any{"type": "object", "properties": map[string]any{"offset": map[string]any{"type": "integer"}}},
		},
		{
			Code: ToolGetResume, Title: "读取我的简历", Domain: "career", SourceKind: "cloud_calc", ReadOnly: true, Perms: []string{"workspace.chat.invoke"},
			Description: "读取本人选定简历的最新内容、草稿状态和 revision，禁止将未确认内容当成事实。",
			InputSchema: map[string]any{"type": "object", "required": []string{"resume_id"}, "properties": map[string]any{"resume_id": map[string]any{"type": "string"}}},
		},
		{
			Code: ToolResume, Title: "写入我的简历草稿", Domain: "career", SourceKind: "cloud_calc", Perms: []string{"workspace.chat.invoke"},
			Description: "把简历原始附件从本次对话的沙箱上传到文件服务，并把结构化内容写入「我的简历」待确认草稿。解析附件必须传 original_path。新建传 title，更新传 resume_id 和 revision，只传修改字段；数组整体替换。不得虚构经历。",
			InputSchema: map[string]any{"type": "object", "properties": map[string]any{
				"resume_id":     map[string]any{"type": "string", "description": "更新时从 list_resumes 获取；新建省略"},
				"revision":      map[string]any{"type": "integer", "description": "更新时必填当前版本号"},
				"original_path": map[string]any{"type": "string", "description": "用户提供的原始沙箱附件路径，例如 files/简历.pdf，禁止使用生成物"},
				"title":         map[string]any{"type": "string", "description": "简历名称，如 数据分析师 · 校招"},
				"name":          map[string]any{"type": "string"},
				"target":        map[string]any{"type": "string", "description": "目标岗位"},
				"city":          map[string]any{"type": "string"},
				"phone":         map[string]any{"type": "string"},
				"email":         map[string]any{"type": "string"},
				"summary":       map[string]any{"type": "string"},
				"education":     resumeEntries("学校", "专业和学历"), "experience": resumeEntries("公司", "职位"), "projects": resumeEntries("项目名称", "角色"),
				"skills": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
				"awards": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
			}},
		},
		{
			Code:        ToolConnectorList,
			Title:       "查看已接入外部业务系统",
			Domain:      "connector",
			SourceKind:  "remote_mcp",
			ReadOnly:    true,
			Perms:       []string{"workspace.connector.read"},
			Description: "列出当前企业已启用的外部系统 MCP 连接器、在线状态及当前员工是否已完成个人账号授权绑定。",
			InputSchema: map[string]any{
				"type":       "object",
				"properties": map[string]any{},
			},
		},
		{
			Code:        ToolDossierList,
			Title:       "检索卷宗库历史报告",
			Domain:      "dossier",
			SourceKind:  "cloud_calc",
			ReadOnly:    true,
			Perms:       []string{"workspace.dossier.read"},
			Description: "按关键词检索当前租户卷宗库已归档的标准报告（PDF/Word/Excel/PPT/MD），返回卷宗 id 与 file_id，随后可调用 dossier_read_file 读取内容。",
			InputSchema: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"keyword": map[string]any{"type": "string", "description": "文件名搜索关键词"},
				},
			},
		},
		{
			Code:        ToolDossierRead,
			Title:       "读取卷宗库归档文件",
			Domain:      "dossier",
			SourceKind:  "cloud_calc",
			ReadOnly:    true,
			Perms:       []string{"workspace.dossier.read"},
			Description: "读取企业卷宗库中指定归档文件（传入 dossier_list_files 返回的 id 或 file_id）：文本类卷宗直接返回正文内容，PDF/Excel/Word 类卷宗自动挂载至沙箱 files/ 目录供解析。",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"id"},
				"properties": map[string]any{
					"id":        map[string]any{"type": "string", "description": "卷宗 id 或 file_id"},
					"max_chars": map[string]any{"type": "integer", "description": "文本最大返回字符数，默认 6000"},
				},
			},
		},
		{
			Code:        ToolDesktopListDir,
			Title:       "读取本机授权目录文件列表",
			Domain:      "desktop",
			SourceKind:  "desktop_local",
			ReadOnly:    true,
			Perms:       []string{"workspace.connector.read"},
			Description: "通过 WSS 反向桥接列出员工已在线授权本机目录下的 Excel/Word/PDF 台账清单（只读）。",
			InputSchema: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"path": map[string]any{"type": "string", "description": "已授权本机目录路径"},
				},
			},
		},
		{
			Code:        ToolDesktopExtract,
			Title:       "批量解析本机台账与合同文档",
			Domain:      "desktop",
			SourceKind:  "desktop_local",
			ReadOnly:    true,
			Perms:       []string{"workspace.connector.read"},
			Description: "在员工在线办公室电脑本地沙箱内解析 PDF/Word/Excel 内容并返回结构化摘要（文件原文不出内网白名单目录）。",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"path"},
				"properties": map[string]any{
					"path":    map[string]any{"type": "string", "description": "目标文件或目录路径"},
					"pattern": map[string]any{"type": "string", "description": "文件名匹配规则，如 *.xlsx"},
				},
			},
		},
		{
			Code:        ToolDesktopWriteXlsx,
			Title:       "写入本机 Excel 汇总报表",
			Domain:      "desktop",
			SourceKind:  "desktop_local",
			ReadOnly:    false,
			Confirm:     true,
			Risk:        "high",
			Effect:      "将在您已授权的本机目录下创建或覆盖写入 Excel 报表文件",
			Perms:       []string{"workspace.chat.invoke"},
			Description: "在员工授权的本机目录生成或更新 Excel 报表（高风险写操作，必须经人工确认签发单次票据后执行）。",
			InputSchema: map[string]any{
				"type":     "object",
				"required": []string{"file_path", "sheet_name"},
				"properties": map[string]any{
					"file_path":  map[string]any{"type": "string", "description": "目标本机输出路径"},
					"sheet_name": map[string]any{"type": "string", "description": "工作表名称"},
					"rows":       map[string]any{"type": "array", "description": "二维行数据", "items": map[string]any{"type": "object"}},
				},
			},
		},
	}
}

func resumeEntries(org, role string) map[string]any {
	return map[string]any{"type": "array", "items": map[string]any{"type": "object", "properties": map[string]any{
		"organization": map[string]any{"type": "string", "description": org},
		"role":         map[string]any{"type": "string", "description": role},
		"period":       map[string]any{"type": "string", "description": "起止时间"},
		"description":  map[string]any{"type": "string", "description": "经历和成果"},
	}}}
}
