package catalog

type Manifest struct {
	SchemaVersion int             `json:"schema_version"`
	Version       string          `json:"version"`
	CreatedAt     string          `json:"created_at"`
	Input         ManifestInput   `json:"input"`
	Lexicon       ManifestLexicon `json:"lexicon"`
	Params        map[string]any  `json:"params"`
	DataQuality   map[string]any  `json:"data_quality"`
	Metrics       map[string]any  `json:"metrics"`
	Files         map[string]any  `json:"files"`
	Warnings      []string        `json:"warnings"`
}

type ManifestInput struct {
	FileName string `json:"file_name"`
	SHA256   string `json:"sha256"`
	Sheet    string `json:"sheet"`
	RowCount int    `json:"row_count"`
}

type ManifestLexicon struct {
	FileName             string   `json:"file_name"`
	SHA256               string   `json:"sha256"`
	Version              string   `json:"version"`
	Description          string   `json:"description"`
	SkillCount           int      `json:"skill_count"`
	SimilaritySkillCount int      `json:"similarity_skill_count"`
	GeneralSkillCount    int      `json:"general_skill_count"`
	CategoryCount        int      `json:"category_count"`
	Categories           []string `json:"categories"`
}

type Skill struct {
	Code     string   `json:"code"`
	Name     string   `json:"name"`
	Aliases  []string `json:"aliases"`
	Category string   `json:"category"`
	General  bool     `json:"general"`
}

type SkillFile struct {
	Version     string  `json:"version"`
	Description string  `json:"description"`
	Skills      []Skill `json:"skills"`
}

type Education struct {
	Label string `json:"label"`
	Rank  *int   `json:"rank"`
}

type CompanyType struct {
	Label string `json:"label"`
	Rank  *int   `json:"rank"`
}

type SalaryBand struct {
	Lower float64 `json:"lower"`
	Upper float64 `json:"upper"`
}

type TopTitle struct {
	Title string `json:"title"`
	Count int    `json:"count"`
}

type Occupation struct {
	ID                  string             `json:"id"`
	Name                string             `json:"name"`
	PostingCount        int                `json:"posting_count"`
	SkilledPostingCount int                `json:"skilled_posting_count"`
	LabelSource         string             `json:"label_source"`
	Degree              int                `json:"degree"`
	SkillRates          map[string]float64 `json:"skill_rates"`
	CategoryRates       map[string]float64 `json:"category_rates"`
	TopTitles           []TopTitle         `json:"top_titles"`
	Education           *Education         `json:"education"`
	CompanyType         *CompanyType       `json:"company_type"`
	SalaryBandMonthly   *SalaryBand        `json:"salary_band_monthly"`
}

type Edge struct {
	Source             string  `json:"source"`
	Target             string  `json:"target"`
	Weight             float64 `json:"weight"`
	BaseSimilarity     float64 `json:"base_similarity"`
	SkillSimilarity    float64 `json:"skill_similarity"`
	CategorySimilarity float64 `json:"category_similarity"`
	EducationFactor    float64 `json:"education_factor"`
	SalaryFactor       float64 `json:"salary_factor"`
	CompanyFactor      float64 `json:"company_factor"`
}

type Job struct {
	JobID             string      `json:"job_id"`
	SourceRow         int         `json:"source_row"`
	Title             string      `json:"title"`
	TitleRaw          string      `json:"title_raw"`
	Company           string      `json:"company"`
	RecruitmentType   string      `json:"recruitment_type"`
	RecruitmentTypes  []string    `json:"recruitment_types"`
	GraduationYears   []string    `json:"graduation_years"`
	Category          string      `json:"category"`
	CompanyType       string      `json:"company_type"`
	Industry          string      `json:"industry"`
	Cities            []string    `json:"cities"`
	CityCount         *int        `json:"city_count"`
	CityScope         string      `json:"city_scope"`
	EducationMin      string      `json:"education_min"`
	EducationRank     *int        `json:"education_rank"`
	EducationAccepted []string    `json:"education_accepted"`
	Majors            []string    `json:"majors"`
	SalaryText        string      `json:"salary_text"`
	SalaryMin         *float64    `json:"salary_min"`
	SalaryMax         *float64    `json:"salary_max"`
	SalaryPeriod      string      `json:"salary_period"`
	SalaryBandMonthly *[2]float64 `json:"salary_band_monthly"`
	DuplicateCount    *int        `json:"duplicate_count"`
	Description       string      `json:"description"`
	ApplyURL          string      `json:"apply_url"`
	Skills            []string    `json:"skills"`
	SkillCount        int         `json:"skill_count"`
	OccupationID      string      `json:"occupation_id"`
}
