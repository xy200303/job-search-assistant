from resume_assistant_analytics.ingest import (
    clean_cluster_title,
    clean_title,
    clean_skill_text,
    is_clean_label_title,
    monthly_salary_band,
)


def test_clean_title_removes_company_year_and_job_code():
    assert (
        clean_title(
            "厦门亿联网络技术股份有限公司（27届校招提前批） (27届)",
            "厦门亿联网络技术股份有限公司",
        )
        == "储备岗"
    )
    assert clean_title("国内工业管培生(J11302) (27届)") == "国内工业管培生"
    assert (
        clean_title(
            "深圳市儿童医院中医科招聘启事 (25届)",
            "深圳市儿童医院",
        )
        == "中医科"
    )
    assert clean_title("管理培训生（质量） (27届)") == "管理培训生(质量)"


def test_monthly_salary_band_normalizes_period():
    assert monthly_salary_band(200, 300, "日") == (4350.0, 6525.0)
    assert monthly_salary_band(100000, 120000, "年") == (8333.33, 10000.0)
    assert monthly_salary_band(None, 100, "月") is None


def test_clean_skill_text_removes_template_metadata():
    description = (
        "此岗位工作地点：北京市、上海市\n"
        "岗位职责\n"
        "1. 使用 Python 完成数据清洗\n"
        "2. 专业：人工智能、市场营销、计算机科学与技术\n"
        "岗位要求\n"
        "1. 学历要求：本科\n"
        "2. 招聘类型：校招\n"
        "3. 熟悉 SQL 和 Excel"
    )
    cleaned = clean_skill_text(description)
    assert "Python" in cleaned
    assert "SQL" in cleaned
    assert "北京市" not in cleaned
    assert "人工智能" not in cleaned
    assert "招聘类型" not in cleaned


def test_clean_cluster_title_separates_role_from_employment_level():
    assert clean_cluster_title("财务实习生") == "财务"
    assert clean_cluster_title("人力资源实习生") == "人力资源"
    assert clean_cluster_title("数据分析实习生") == "数据分析"
    assert clean_cluster_title("管理培训生（质量）") == "质量"
    assert clean_cluster_title("实习生") == "实习生"


def test_clean_label_title_rejects_advertising_titles_but_keeps_roles():
    assert is_clean_label_title("数据分析师")
    assert is_clean_label_title("招聘专员")
    assert is_clean_label_title("品牌商家业务运营")
    assert not is_clean_label_title("北京链家急聘 无责底薪6000,月度晋升2.5w")
    assert not is_clean_label_title("接受 事少 +免费住宿")
    assert not is_clean_label_title("21- /贝壳找房大平台/无责底薪6000")
    assert not is_clean_label_title("【上市公司】诚聘销售代表")
