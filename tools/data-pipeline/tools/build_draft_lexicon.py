"""生成招聘数据岗位技能词典草稿。

这个脚本是词典的人工维护入口：修改下面的类别和技能后重新运行，
再通过 validate-lexicon 检查。生成结果会由人工审核后作为新版本使用。
"""

from __future__ import annotations

import json
import re
from pathlib import Path


CATEGORIES = {
    "ai": "人工智能",
    "programming": "编程语言",
    "software": "软件开发",
    "data": "数据与统计",
    "database": "数据库",
    "office": "办公软件",
    "design": "设计与创意",
    "engineering": "工程与制造",
    "electrical": "电气与电子",
    "civil": "土木与建筑",
    "finance": "财务与金融",
    "marketing": "市场与销售",
    "operations": "运营与客户",
    "hr": "人力资源",
    "admin": "行政与法务",
    "supply_chain": "供应链与采购",
    "medical": "医疗与健康",
    "education": "教育与培训",
    "product": "产品与项目",
    "infrastructure": "运维与网络",
    "industry": "行业知识",
    "enterprise_system": "企业系统",
    "language": "语言能力",
    "communication": "沟通协作",
    "work_quality": "工作素养",
    "thinking": "思维与学习",
}

GENERAL_CATEGORIES = {
    CATEGORIES["language"],
    CATEGORIES["communication"],
    CATEGORIES["work_quality"],
    CATEGORIES["thinking"],
}


def build_skills() -> list[dict[str, object]]:
    skills: list[dict[str, object]] = []
    seen_codes: set[str] = set()
    seen_names: set[str] = set()
    alias_owner: dict[str, str] = {}

    def add(
        code: str,
        name: str,
        category_key: str,
        aliases: list[str] | None = None,
    ) -> None:
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]*", code):
            raise ValueError(f"invalid code: {code}")
        if code in seen_codes:
            raise ValueError(f"duplicate code: {code}")
        if name.casefold() in seen_names:
            raise ValueError(f"duplicate name: {name}")
        category = CATEGORIES[category_key]
        normalized_aliases: list[str] = []
        for alias in [name, *(aliases or [])]:
            alias = alias.strip()
            if alias and alias not in normalized_aliases:
                normalized_aliases.append(alias)
        for alias in normalized_aliases:
            key = alias.casefold()
            owner = alias_owner.get(key)
            if owner is not None and owner != code:
                raise ValueError(
                    f"alias {alias!r} belongs to both {owner} and {code}"
                )
            alias_owner[key] = code
        seen_codes.add(code)
        seen_names.add(name.casefold())
        skills.append(
            {
                "code": code,
                "name": name,
                "aliases": normalized_aliases,
                "category": category,
                "general": category in GENERAL_CATEGORIES,
            }
        )

    # 人工智能
    add("ai", "人工智能", "ai", ["AI"])
    add("machine_learning", "机器学习", "ai", ["Machine Learning", "ML"])
    add("deep_learning", "深度学习", "ai", ["Deep Learning"])
    add("nlp", "自然语言处理", "ai", ["NLP"])
    add("computer_vision", "计算机视觉", "ai", ["Computer Vision"])
    add("llm", "大语言模型", "ai", ["大模型", "LLM", "Large Language Model"])
    add("aigc", "生成式人工智能", "ai", ["AIGC", "生成式AI"])
    add("rag", "检索增强生成", "ai", ["RAG"])
    add("agent", "智能体", "ai", ["Agent", "Agentic"])
    add("prompt_engineering", "提示词工程", "ai", ["提示词", "Prompt Engineering", "Prompt"])
    add("model_tuning", "模型微调", "ai", ["微调", "Fine-tuning", "Fine-tune", "SFT"])
    add("reinforcement_learning", "强化学习", "ai", ["Reinforcement Learning"])
    add("rlhf", "人类反馈强化学习", "ai", ["RLHF"])
    add("tensorflow", "TensorFlow", "ai")
    add("pytorch", "PyTorch", "ai")
    add("transformer", "Transformer", "ai")
    add("cuda", "CUDA", "ai")
    add("vector_database", "向量数据库", "ai", ["Vector Database"])
    add("speech_recognition", "语音识别", "ai", ["Speech Recognition", "ASR"])
    add("recommender_system", "推荐系统", "ai", ["推荐算法"])
    add("knowledge_graph", "知识图谱", "ai", ["Knowledge Graph"])
    add("multimodal", "多模态", "ai", ["Multimodal"])

    # 编程语言
    add("python", "Python", "programming", ["Python3"])
    add("java", "Java", "programming")
    add("javascript", "JavaScript", "programming", ["JS"])
    add("typescript", "TypeScript", "programming")
    add("go", "Go", "programming", ["Golang"])
    add("c", "C语言", "programming", ["C"])
    add("cpp", "C++", "programming", ["CPP"])
    add("csharp", "C#", "programming", ["C Sharp"])
    add("php", "PHP", "programming")
    add("ruby", "Ruby", "programming")
    add("swift", "Swift", "programming")
    add("kotlin", "Kotlin", "programming")
    add("objective_c", "Objective-C", "programming", ["ObjC"])
    add("rust", "Rust", "programming")
    add("scala", "Scala", "programming")
    add("r_lang", "R语言", "programming", ["RStudio"])
    add("matlab", "MATLAB", "programming")
    add("shell", "Shell", "programming", ["Bash", "Shell脚本", "PowerShell"])
    add("html", "HTML", "programming", ["HTML5"])
    add("css", "CSS", "programming", ["CSS3"])
    add("dart", "Dart", "programming")
    add("lua", "Lua", "programming")
    add("perl", "Perl", "programming")
    add("visual_basic", "Visual Basic", "programming", ["VB", "VBA"])

    # 软件开发
    add("react", "React", "software", ["React.js", "ReactJS"])
    add("vue", "Vue", "software", ["Vue.js", "Vue2", "Vue3"])
    add("angular", "Angular", "software", ["AngularJS"])
    add("nodejs", "Node.js", "software", ["NodeJS"])
    add("nextjs", "Next.js", "software", ["NextJS"])
    add("jquery", "jQuery", "software")
    add("spring", "Spring", "software", ["Spring Boot", "Spring Cloud", "Spring MVC"])
    add("django", "Django", "software")
    add("flask", "Flask", "software")
    add("fastapi", "FastAPI", "software")
    add("laravel", "Laravel", "software")
    add("aspnet", "ASP.NET", "software", ["ASP.NET Core"])
    add("dotnet", ".NET", "software", [".NET Core"])
    add("restful_api", "RESTful API", "software", ["REST API", "RESTful"])
    add("graphql", "GraphQL", "software")
    add("microservices", "微服务", "software", ["Microservices"])
    add("distributed_systems", "分布式系统", "software", ["Distributed Systems"])
    add("software_testing", "软件测试", "software", ["测试用例"])
    add("test_automation", "自动化测试", "software", ["Automated Testing"])
    add("selenium", "Selenium", "software")
    add("junit", "JUnit", "software")
    add("android", "Android", "software", ["安卓"])
    add("ios", "iOS", "software", ["iOS开发"])
    add("flutter", "Flutter", "software")
    add("react_native", "React Native", "software")
    add("wechat_miniprogram", "微信小程序", "software", ["小程序开发", "微信小程序开发"])
    add("unity", "Unity", "software", ["Unity3D"])
    add("unreal_engine", "Unreal Engine", "software", ["UE4", "UE5"])

    # 数据与统计
    add("data_analysis", "数据分析", "data", ["Data Analysis"])
    add("data_mining", "数据挖掘", "data", ["Data Mining"])
    add("data_modeling", "数据建模", "data", ["维度建模"])
    add("statistics", "统计分析", "data", ["统计", "Statistics"])
    add("data_visualization", "数据可视化", "data", ["Data Visualization"])
    add("etl", "ETL", "data")
    add("data_warehouse", "数据仓库", "data", ["Data Warehouse"])
    add("data_governance", "数据治理", "data")
    add("metrics_system", "指标体系", "data", ["指标设计"])
    add("ab_testing", "A/B测试", "data", ["AB测试", "A/B Test"])
    add("user_profile", "用户画像", "data", ["用户标签"])
    add("data_cleaning", "数据清洗", "data", ["Data Cleaning"])
    add("business_intelligence", "商业智能", "data", ["BI"])
    add("tableau", "Tableau", "data")
    add("power_bi", "Power BI", "data", ["PowerBI"])
    add("spss", "SPSS", "data")
    add("sas", "SAS", "data")
    add("echarts", "ECharts", "data")

    # 数据库
    add("sql", "SQL", "database", ["SQL语言"])
    add("mysql", "MySQL", "database")
    add("postgresql", "PostgreSQL", "database", ["Postgres"])
    add("oracle_db", "Oracle", "database", ["Oracle数据库"])
    add("sql_server", "SQL Server", "database", ["MSSQL"])
    add("mongodb", "MongoDB", "database", ["Mongo"])
    add("redis", "Redis", "database")
    add("elasticsearch", "Elasticsearch", "database")

    # 办公软件
    add("word", "Word", "office", ["Microsoft Word"])
    add("excel", "Excel", "office", ["Microsoft Excel"])
    add("powerpoint", "PowerPoint", "office", ["PPT", "Microsoft PowerPoint"])
    add("office_suite", "Office办公软件", "office", ["Office", "MS Office", "Microsoft Office"])
    add("wps", "WPS", "office", ["WPS Office"])
    add("visio", "Visio", "office")

    # 设计与创意
    add("photoshop", "Photoshop", "design", ["PS"])
    add("illustrator", "Illustrator", "design", ["Adobe Illustrator"])
    add("figma", "Figma", "design")
    add("axure", "Axure", "design", ["Axure RP"])
    add("ui_design", "UI设计", "design", ["UI", "用户界面设计"])
    add("ux_design", "UX设计", "design", ["UX", "用户体验设计"])
    add("interaction_design", "交互设计", "design", ["Interaction Design"])
    add("graphic_design", "平面设计", "design", ["Graphic Design"])
    add("visual_design", "视觉设计", "design", ["Visual Design"])
    add("video_editing", "视频剪辑", "design", ["视频编辑"])
    add("premiere", "Premiere Pro", "design", ["Premiere"])
    add("after_effects", "After Effects", "design")
    add("three_d_modeling", "3D建模", "design", ["三维建模"])
    add("cinema4d", "Cinema 4D", "design", ["C4D"])
    add("sketchup", "SketchUp", "design")
    add("three_ds_max", "3ds Max", "design", ["3DMAX"])
    add("maya", "Maya", "design")
    add("blender", "Blender", "design")
    add("photography", "摄影", "design", ["Photography"])
    add("copywriting", "文案撰写", "design", ["文案", "Copywriting"])
    add("content_planning", "内容策划", "design", ["Content Planning"])
    add("creative_planning", "创意策划", "design", ["Creative Planning"])

    # 工程与制造
    add("cad", "CAD", "engineering")
    add("solidworks", "SolidWorks", "engineering", ["Solid Works"])
    add("catia", "CATIA", "engineering")
    add("ug_nx", "UG/NX", "engineering", ["UG", "NX"])
    add("creo", "Creo", "engineering", ["Pro/E", "ProE"])
    add("ansys", "ANSYS", "engineering")
    add("mechanical_design", "机械设计", "engineering", ["Mechanical Design"])
    add("mold_design", "模具设计", "engineering", ["Mold Design"])
    add("process_engineering", "工艺工程", "engineering", ["工艺设计", "Process Engineering"])
    add("production_management", "生产管理", "engineering", ["Production Management"])
    add("equipment_maintenance", "设备维护", "engineering", ["设备管理"])
    add("quality_management", "质量管理", "engineering", ["Quality Management"])
    add("quality_control", "质量控制", "engineering", ["Quality Control", "QC"])
    add("six_sigma", "六西格玛", "engineering", ["Six Sigma"])
    add("lean_production", "精益生产", "engineering", ["Lean Manufacturing"])
    add("cnc", "数控加工", "engineering", ["CNC", "数控"])
    add("welding", "焊接工艺", "engineering", ["Welding"])

    # 电气与电子
    add("pcb", "PCB", "electrical")
    add("plc", "PLC", "electrical")
    add("fpga", "FPGA", "electrical")
    add("verilog", "Verilog", "electrical")
    add("vhdl", "VHDL", "electrical")
    add("eda", "EDA", "electrical", ["EDA工具"])
    add("microcontroller", "单片机", "electrical", ["MCU"])
    add("embedded", "嵌入式", "electrical", ["Embedded"])
    add("circuit_design", "电路设计", "electrical", ["Circuit Design"])
    add("hardware_debug", "硬件调试", "electrical", ["硬件测试"])
    add("communication_protocol", "通信协议", "electrical", ["Communication Protocol"])
    add("signal_processing", "信号处理", "electrical", ["Signal Processing"])
    add("electrical_design", "电气设计", "electrical", ["Electrical Design"])
    add("industrial_automation", "工业自动化", "electrical", ["Industrial Automation"])
    add("robotics", "机器人", "electrical", ["Robotics"])

    # 土木与建筑
    add("autocad", "AutoCAD", "civil")
    add("revit", "Revit", "civil")
    add("bim", "BIM", "civil")
    add("pkpm", "PKPM", "civil")
    add("glodon", "广联达", "civil", ["Glodon"])
    add("architectural_design", "建筑设计", "civil", ["Architectural Design"])
    add("construction_management", "施工管理", "civil", ["Construction Management"])
    add("engineering_survey", "工程测量", "civil", ["Engineering Surveying"])
    add("cost_engineering", "工程造价", "civil", ["工程造价管理"])
    add("bidding", "招投标", "civil", ["招标", "投标"])
    add("engineering_supervision", "工程监理", "civil", ["监理"])
    add("water_supply_drainage", "给排水", "civil", ["Water Supply and Drainage"])
    add("hvac", "暖通", "civil", ["HVAC"])
    add("building_construction", "建筑施工", "civil", ["建筑施工技术"])

    # 财务与金融
    add("accounting", "会计", "finance", ["Accounting"])
    add("financial_analysis", "财务分析", "finance", ["Financial Analysis"])
    add("auditing", "审计", "finance", ["Auditing"])
    add("taxation", "税务", "finance", ["Tax"])
    add("cost_management", "成本管理", "finance", ["Cost Management"])
    add("budget_management", "预算管理", "finance", ["Budgeting"])
    add("financial_modeling", "财务建模", "finance", ["Financial Modeling"])
    add("risk_management", "风险管理", "finance", ["风控", "Risk Management"])
    add("compliance_management", "合规管理", "finance", ["合规", "Compliance"])
    add("investment_analysis", "投资分析", "finance", ["Investment Analysis"])
    add("securities_analysis", "证券分析", "finance", ["证券研究"])
    add("valuation", "估值建模", "finance", ["估值"])
    add("credit_business", "信贷业务", "finance", ["信贷"])
    add("insurance_business", "保险业务", "finance", ["保险产品", "保险销售", "保险学", "保险行业", "Insurance"])
    add("cpa", "CPA", "finance", ["注册会计师"])
    add("cfa", "CFA", "finance", ["特许金融分析师"])
    add("frm", "FRM", "finance")
    add("acca", "ACCA", "finance")

    # 市场与销售
    add("marketing", "市场营销", "marketing", ["Marketing"])
    add("market_research", "市场调研", "marketing", ["市场调查"])
    add("market_analysis", "市场分析", "marketing", ["Market Analysis"])
    add("brand_planning", "品牌策划", "marketing", ["品牌推广"])
    add("event_planning", "活动策划", "marketing", ["Event Planning"])
    add("business_negotiation", "商务谈判", "marketing", ["Negotiation"])
    add("customer_development", "客户开发", "marketing", ["客户拓展"])
    add("channel_management", "渠道管理", "marketing", ["Channel Management"])
    add("crm", "客户关系管理", "marketing", ["CRM"])
    add("sales_management", "销售管理", "marketing", ["Sales Management"])
    add("digital_marketing", "数字营销", "marketing", ["Digital Marketing"])
    add("advertising", "广告投放", "marketing", ["广告优化"])
    add("seo", "SEO", "marketing", ["搜索引擎优化"])
    add("sem", "SEM", "marketing", ["搜索引擎营销"])
    add("content_marketing", "内容营销", "marketing", ["Content Marketing"])
    add("public_relations", "公共关系", "marketing", ["公关"])
    add("kol", "KOL运营", "marketing", ["KOL", "关键意见领袖"])

    # 运营与客户
    add("new_media_operation", "新媒体运营", "operations", ["New Media Operations"])
    add("content_operation", "内容运营", "operations", ["Content Operations"])
    add("user_operation", "用户运营", "operations", ["User Operations"])
    add("community_operation", "社群运营", "operations", ["Community Operations"])
    add("ecommerce_operation", "电商运营", "operations", ["E-commerce Operations"])
    add("product_operation", "产品运营", "operations", ["Product Operations"])
    add("customer_service", "客户服务", "operations", ["Customer Service", "客服"])
    add("customer_service_management", "客服管理", "operations", ["客服团队管理"])
    add("short_video_operation", "短视频运营", "operations", ["抖音运营", "TikTok运营"])

    # 人力资源
    add("recruiting", "招聘管理", "hr", ["招聘专员", "招聘经理", "招聘流程", "Recruitment", "Recruiting"])
    add("training_management", "培训管理", "hr", ["员工培训", "培训体系", "培训项目", "培训工作", "负责培训", "组织培训", "Training"])
    add("performance_management", "绩效管理", "hr", ["Performance Management"])
    add("compensation_benefits", "薪酬福利", "hr", ["薪酬管理", "Compensation and Benefits"])
    add("employee_relations", "员工关系", "hr", ["Employee Relations"])
    add("labor_law", "劳动法", "hr", ["Labor Law"])
    add("organizational_development", "组织发展", "hr", ["组织建设"])
    add("hrbp", "HRBP", "hr", ["人力资源业务伙伴"])
    add("talent_assessment", "人才测评", "hr", ["Talent Assessment"])
    add("hr_planning", "人力资源规划", "hr", ["HR Planning"])

    # 行政与法务
    add("administration", "行政管理", "admin", ["Administrative Management"])
    add("official_writing", "公文写作", "admin", ["公文"])
    add("meeting_organization", "会议组织", "admin", ["会议管理"])
    add("archives_management", "档案管理", "admin", ["Records Management"])
    add("legal_research", "法律检索", "admin", ["Legal Research"])
    add("contract_review", "合同审核", "admin", ["合同审查", "Contract Review"])
    add("ip_management", "知识产权", "admin", ["IP管理"])
    add("litigation", "诉讼管理", "admin", ["诉讼"])

    # 供应链与采购
    add("procurement", "采购管理", "supply_chain", ["采购"])
    add("supplier_management", "供应商管理", "supply_chain", ["Supplier Management"])
    add("inventory_management", "库存管理", "supply_chain", ["Inventory Management"])
    add("logistics_management", "物流管理", "supply_chain", ["Logistics"])
    add("supply_chain", "供应链管理", "supply_chain", ["供应链", "Supply Chain"])
    add("warehouse_management", "仓储管理", "supply_chain", ["仓储"])
    add("production_planning", "生产计划", "supply_chain", ["PMC", "计划管理"])
    add("order_management", "订单管理", "supply_chain", ["Order Management"])
    add("bom", "BOM", "supply_chain", ["物料清单"])

    # 医疗与健康
    add("nursing", "护理", "medical", ["Nursing"])
    add("clinical_medicine", "临床医学", "medical", ["临床"])
    add("pharmacy", "药学", "medical", ["Pharmacy"])
    add("pharmaceutical_analysis", "药物分析", "medical", ["Pharmaceutical Analysis"])
    add("medical_laboratory", "医学检验", "medical", ["Medical Laboratory"])
    add("medical_devices", "医疗器械", "medical", ["Medical Devices"])
    add("health_management", "健康管理", "medical", ["Health Management"])
    add("rehabilitation", "康复治疗", "medical", ["Rehabilitation"])
    add("public_health", "公共卫生", "medical", ["Public Health"])

    # 教育与培训
    add("curriculum_design", "课程设计", "education", ["Curriculum Design"])
    add("instructional_design", "教学设计", "education", ["Instructional Design"])
    add("teaching", "授课", "education", ["教学", "Teaching"])
    add("teaching_research", "教研", "education", ["教学研究"])
    add("class_management", "班级管理", "education", ["Classroom Management"])
    add("teacher_certificate", "教师资格证", "education", ["教师资格"])
    add("student_management", "学生管理", "education", ["Student Affairs"])

    # 产品与项目
    add("project_management", "项目管理", "product", ["Project Management"])
    add("requirement_analysis", "需求分析", "product", ["Requirements Analysis"])
    add("product_design", "产品设计", "product", ["Product Design"])
    add("product_management", "产品管理", "product", ["Product Management"])
    add("user_research", "用户研究", "product", ["User Research"])
    add("agile_scrum", "敏捷开发", "product", ["Scrum", "敏捷项目管理", "Agile"])
    add("business_analysis", "商业分析", "product", ["Business Analysis"])
    add("industry_research", "行业研究", "product", ["行业分析", "行研"])
    add("consulting", "企业咨询", "product", ["管理咨询", "Consulting"])
    add("sop", "SOP", "product", ["标准作业程序"])
    add("pmp", "PMP", "product", ["项目管理专业人士"])

    # 运维与网络
    add("linux", "Linux", "infrastructure")
    add("git", "Git", "infrastructure")
    add("docker", "Docker", "infrastructure")
    add("kubernetes", "Kubernetes", "infrastructure", ["K8s"])
    add("jenkins", "Jenkins", "infrastructure")
    add("nginx", "Nginx", "infrastructure")
    add("cicd", "CI/CD", "infrastructure", ["持续集成", "持续交付"])
    add("cloud_computing", "云计算", "infrastructure", ["Cloud Computing"])
    add("aws", "AWS", "infrastructure", ["Amazon Web Services"])
    add("aliyun", "阿里云", "infrastructure", ["Aliyun"])
    add("tencent_cloud", "腾讯云", "infrastructure", ["Tencent Cloud"])
    add("network_operations", "网络运维", "infrastructure", ["网络管理"])
    add("devops", "DevOps", "infrastructure")
    add("monitoring", "监控运维", "infrastructure", ["可观测性"])
    add("tcp_ip", "TCP/IP", "infrastructure", ["TCP/IP协议", "TCP"])

    # 行业知识
    add("ecommerce", "电子商务", "industry", ["电商"])
    add("cross_border_ecommerce", "跨境电子商务", "industry", ["跨境电商"])
    add("international_trade", "国际贸易", "industry", ["外贸", "外贸业务"])

    # 企业系统
    add("erp", "ERP", "enterprise_system", ["企业资源计划", "ERP系统"])
    add("sap", "SAP", "enterprise_system", ["SAP系统"])
    add("yonyou", "用友", "enterprise_system", ["用友U8", "用友NC"])
    add("kingdee", "金蝶", "enterprise_system", ["金蝶K3", "金蝶云"])

    # 语言能力（通用素质，不进入相似度向量）
    add("english", "英语", "language", ["English"])
    add("cet4", "大学英语四级", "language", ["CET-4", "CET4", "英语四级"])
    add("cet6", "大学英语六级", "language", ["CET-6", "CET6", "英语六级"])
    add("tem4", "英语专业四级", "language", ["TEM4", "专四"])
    add("tem8", "英语专业八级", "language", ["TEM8", "专八"])
    add("toefl", "托福", "language", ["TOEFL"])
    add("ielts", "雅思", "language", ["IELTS"])
    add("japanese", "日语", "language", ["Japanese"])
    add("korean", "韩语", "language", ["Korean"])
    add("french", "法语", "language", ["French"])
    add("german", "德语", "language", ["German"])
    add("spanish", "西班牙语", "language", ["Spanish"])
    add("russian", "俄语", "language", ["Russian"])
    add("mandarin", "普通话", "language", ["Mandarin"])
    add("cantonese", "粤语", "language", ["Cantonese"])

    # 沟通协作（通用素质）
    add("communication", "沟通", "communication", ["沟通能力", "沟通表达", "沟通协调", "沟通交流"])
    add("teamwork", "团队协作", "communication", ["团队合作", "团队精神", "协作能力"])
    add("cross_department", "跨部门协作", "communication", ["跨部门沟通"])
    add("customer_communication", "客户沟通", "communication", ["客户交流"])
    add("presentation", "演讲表达", "communication", ["演讲", "表达能力", "公众演讲"])

    # 工作素养（通用素质）
    add("responsibility", "责任心", "work_quality", ["责任感"])
    add("execution", "执行力", "work_quality", ["执行能力"])
    add("stress_tolerance", "抗压能力", "work_quality", ["抗压性", "抗压"])
    add("service_awareness", "服务意识", "work_quality", ["客户意识"])
    add("time_management", "时间管理", "work_quality")
    add("attention_to_detail", "细节把控", "work_quality", ["注重细节"])
    add("professionalism", "职业道德", "work_quality", ["职业操守"])
    add("initiative", "主动性", "work_quality", ["主动积极"])

    # 思维与学习（通用素质）
    add("learning_ability", "学习能力", "thinking", ["快速学习", "持续学习"])
    add("logical_thinking", "逻辑思维", "thinking")
    add("analytical_ability", "分析能力", "thinking", ["分析判断能力"])
    add("problem_solving", "问题解决", "thinking", ["解决问题", "问题解决能力"])
    add("innovation", "创新能力", "thinking", ["创新思维"])
    add("critical_thinking", "批判性思维", "thinking")
    add("structured_thinking", "结构化思维", "thinking", ["结构化思考"])
    add("information_retrieval", "信息检索", "thinking", ["资料检索"])

    return skills


def main() -> None:
    skills = build_skills()
    target = Path(__file__).resolve().parents[1] / "lexicon" / "skills_v1.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(
            {
                "version": "draft-2026.12-v1",
                "description": "基于职优越 5 万条招聘数据和常见岗位技能整理的项目自建草稿，等待人工审核。",
                "skills": skills,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"wrote {len(skills)} skills to {target}")


if __name__ == "__main__":
    main()
