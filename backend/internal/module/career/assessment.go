package career

import (
	"context"
	"encoding/json"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

const assessmentInstrumentVersion = "riasec-36-v1"

var assessmentDimensions = []string{"R", "I", "A", "S", "E", "C"}

var assessmentDimensionLabels = map[string]string{
	"R": "现实型",
	"I": "研究型",
	"A": "艺术型",
	"S": "社会型",
	"E": "企业型",
	"C": "常规型",
}

type AssessmentQuestion struct {
	ID        string `json:"id"`
	Dimension string `json:"dimension"`
	Text      string `json:"text"`
}

type AssessmentScaleOption struct {
	Value int    `json:"value"`
	Label string `json:"label"`
}

type AssessmentQuestionsResponse struct {
	InstrumentVersion string                  `json:"instrument_version"`
	Title             string                  `json:"title"`
	Note              string                  `json:"note"`
	Dimensions        map[string]string       `json:"dimensions"`
	Scale             []AssessmentScaleOption `json:"scale"`
	Questions         []AssessmentQuestion    `json:"questions"`
}

type AssessmentResult struct {
	ID                string             `json:"id"`
	InstrumentVersion string             `json:"instrument_version"`
	Scores            map[string]float64 `json:"scores"`
	HollandCode       string             `json:"holland_code"`
	DimensionLabels   map[string]string  `json:"dimension_labels"`
	CompletedAt       time.Time          `json:"completed_at"`
}

var assessmentQuestions = []AssessmentQuestion{
	{ID: "r1", Dimension: "R", Text: "我喜欢动手修理或组装物品。"},
	{ID: "r2", Dimension: "R", Text: "我愿意操作机器、工具或设备来完成工作。"},
	{ID: "r3", Dimension: "R", Text: "相比长时间讨论，我更喜欢直接动手解决问题。"},
	{ID: "r4", Dimension: "R", Text: "我对机械、电子或工程技术有浓厚兴趣。"},
	{ID: "r5", Dimension: "R", Text: "我愿意到现场从事户外或生产一线工作。"},
	{ID: "r6", Dimension: "R", Text: "看到实物成果会让我有成就感。"},

	{ID: "i1", Dimension: "I", Text: "我喜欢分析问题背后的原因。"},
	{ID: "i2", Dimension: "I", Text: "我愿意查阅资料来验证一个想法。"},
	{ID: "i3", Dimension: "I", Text: "我对数学、统计或实验分析有兴趣。"},
	{ID: "i4", Dimension: "I", Text: "遇到复杂问题时，我喜欢先拆解再寻找规律。"},
	{ID: "i5", Dimension: "I", Text: "我喜欢学习新的理论并尝试应用。"},
	{ID: "i6", Dimension: "I", Text: "我享受独立钻研一个技术难题。"},

	{ID: "a1", Dimension: "A", Text: "我喜欢通过文字、图像或音乐表达想法。"},
	{ID: "a2", Dimension: "A", Text: "我经常产生新的创意并愿意尝试。"},
	{ID: "a3", Dimension: "A", Text: "我对设计、排版或视觉呈现比较敏感。"},
	{ID: "a4", Dimension: "A", Text: "我不喜欢一成不变的工作方式。"},
	{ID: "a5", Dimension: "A", Text: "我喜欢创作属于自己的作品。"},
	{ID: "a6", Dimension: "A", Text: "我欣赏并愿意参与审美相关的活动。"},

	{ID: "s1", Dimension: "S", Text: "我愿意主动帮助他人解决问题。"},
	{ID: "s2", Dimension: "S", Text: "我喜欢听别人表达并给予回应。"},
	{ID: "s3", Dimension: "S", Text: "我能较快察觉他人的情绪和需要。"},
	{ID: "s4", Dimension: "S", Text: "我愿意参与培训、分享或教学活动。"},
	{ID: "s5", Dimension: "S", Text: "我喜欢在团队中协调不同的意见。"},
	{ID: "s6", Dimension: "S", Text: "帮助别人成长会让我有成就感。"},

	{ID: "e1", Dimension: "E", Text: "我愿意说服别人接受我的想法。"},
	{ID: "e2", Dimension: "E", Text: "我喜欢承担组织活动或带领团队的任务。"},
	{ID: "e3", Dimension: "E", Text: "我对谈判、销售或商业机会比较感兴趣。"},
	{ID: "e4", Dimension: "E", Text: "我愿意为目标争取资源并推动他人行动。"},
	{ID: "e5", Dimension: "E", Text: "我喜欢在竞争环境中挑战自己。"},
	{ID: "e6", Dimension: "E", Text: "我愿意对结果负责并做决定。"},

	{ID: "c1", Dimension: "C", Text: "我做事习惯先列计划再执行。"},
	{ID: "c2", Dimension: "C", Text: "我能够耐心处理重复而细致的工作。"},
	{ID: "c3", Dimension: "C", Text: "我会认真核对数字和文件细节。"},
	{ID: "c4", Dimension: "C", Text: "我喜欢按清晰的规则和流程办事。"},
	{ID: "c5", Dimension: "C", Text: "我习惯把资料整理得有条理。"},
	{ID: "c6", Dimension: "C", Text: "我愿意在稳定、职责明确的环境中工作。"},
}

func AssessmentQuestions() AssessmentQuestionsResponse {
	return AssessmentQuestionsResponse{
		InstrumentVersion: assessmentInstrumentVersion,
		Title:             "霍兰德职业兴趣测评",
		Note:              "这是系统自建的职业兴趣参考测评，用于帮助探索岗位方向，不是心理诊断，也不等同于正式商业化量表。",
		Dimensions:        copyStringMap(assessmentDimensionLabels),
		Scale: []AssessmentScaleOption{
			{Value: 1, Label: "非常不同意"},
			{Value: 2, Label: "比较不同意"},
			{Value: 3, Label: "一般"},
			{Value: 4, Label: "比较同意"},
			{Value: 5, Label: "非常同意"},
		},
		Questions: assessmentQuestions,
	}
}

func (s *Service) SubmitAssessment(
	ctx context.Context,
	tenantID, userID string,
	answers map[string]int,
) (*AssessmentResult, error) {
	if len(answers) != len(assessmentQuestions) {
		return nil, badRequest("err.career.assessment.incomplete", "请完成全部测评题目")
	}
	known := make(map[string]struct{}, len(assessmentQuestions))
	for _, question := range assessmentQuestions {
		known[question.ID] = struct{}{}
		value, ok := answers[question.ID]
		if !ok {
			return nil, badRequest("err.career.assessment.incomplete", "请完成全部测评题目")
		}
		if value < 1 || value > 5 {
			return nil, badRequest("err.career.assessment.invalid_answer", "每道题的答案应在 1 到 5 之间")
		}
	}
	for id := range answers {
		if _, ok := known[id]; !ok {
			return nil, badRequest("err.career.assessment.unknown_question", "测评答案包含未知题目")
		}
	}

	sums := map[string]int{}
	counts := map[string]int{}
	for _, question := range assessmentQuestions {
		sums[question.Dimension] += answers[question.ID]
		counts[question.Dimension]++
	}
	scores := make(map[string]float64, len(assessmentDimensions))
	for _, dimension := range assessmentDimensions {
		minScore := counts[dimension]
		maxScore := counts[dimension] * 5
		if maxScore == minScore {
			scores[dimension] = 0
		} else {
			scores[dimension] = round4(float64(sums[dimension]-minScore) / float64(maxScore-minScore))
		}
	}
	ordered := append([]string(nil), assessmentDimensions...)
	sort.SliceStable(ordered, func(i, j int) bool {
		if scores[ordered[i]] == scores[ordered[j]] {
			return assessmentDimensionIndex(ordered[i]) < assessmentDimensionIndex(ordered[j])
		}
		return scores[ordered[i]] > scores[ordered[j]]
	})
	codeLength := 3
	if len(ordered) < codeLength {
		codeLength = len(ordered)
	}
	code := strings.ToUpper(strings.Join(ordered[:codeLength], ""))

	answersRaw, err := json.Marshal(answers)
	if err != nil {
		return nil, internalError(err)
	}
	scoresRaw, err := json.Marshal(scores)
	if err != nil {
		return nil, internalError(err)
	}
	id := uuid.NewString()
	completedAt := time.Now()
	if err := s.store.DB.WithContext(ctx).Exec(`
		INSERT INTO career_assessments (
			id, tenant_id, user_id, instrument_version, answers_json, scores_json,
			holland_code, completed_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, id, tenantID, userID, assessmentInstrumentVersion, string(answersRaw),
		string(scoresRaw), code, completedAt).Error; err != nil {
		return nil, internalError(err)
	}
	return &AssessmentResult{
		ID:                id,
		InstrumentVersion: assessmentInstrumentVersion,
		Scores:            scores,
		HollandCode:       code,
		DimensionLabels:   copyStringMap(assessmentDimensionLabels),
		CompletedAt:       completedAt,
	}, nil
}

func (s *Service) LatestAssessment(ctx context.Context, tenantID, userID string) (*AssessmentResult, error) {
	return s.getAssessment(ctx, tenantID, userID, "")
}

func (s *Service) GetAssessment(ctx context.Context, tenantID, userID, id string) (*AssessmentResult, error) {
	return s.getAssessment(ctx, tenantID, userID, id)
}

func (s *Service) getAssessment(ctx context.Context, tenantID, userID, id string) (*AssessmentResult, error) {
	type row struct {
		ID                string    `gorm:"column:id"`
		InstrumentVersion string    `gorm:"column:instrument_version"`
		ScoresJSON        string    `gorm:"column:scores_json"`
		HollandCode       string    `gorm:"column:holland_code"`
		CompletedAt       time.Time `gorm:"column:completed_at"`
	}
	var result row
	var scanResult *gorm.DB
	if strings.TrimSpace(id) != "" {
		scanResult = s.store.DB.WithContext(ctx).Raw(`
			SELECT id::text AS id, instrument_version, scores_json, holland_code, completed_at
			FROM career_assessments
			WHERE tenant_id = ? AND user_id = ? AND id::text = ?
		`, tenantID, userID, strings.TrimSpace(id)).Scan(&result)
	} else {
		scanResult = s.store.DB.WithContext(ctx).Raw(`
			SELECT id::text AS id, instrument_version, scores_json, holland_code, completed_at
			FROM career_assessments
			WHERE tenant_id = ? AND user_id = ?
			ORDER BY completed_at DESC, created_at DESC
			LIMIT 1
		`, tenantID, userID).Scan(&result)
	}
	if scanResult.Error != nil {
		return nil, internalError(scanResult.Error)
	}
	if scanResult.RowsAffected == 0 || result.ID == "" {
		if strings.TrimSpace(id) != "" {
			return nil, notFound("测评记录不存在")
		}
		return nil, nil
	}
	scores := map[string]float64{}
	if result.ScoresJSON != "" {
		if err := json.Unmarshal([]byte(result.ScoresJSON), &scores); err != nil {
			return nil, internalError(err)
		}
	}
	return &AssessmentResult{
		ID:                result.ID,
		InstrumentVersion: result.InstrumentVersion,
		Scores:            scores,
		HollandCode:       result.HollandCode,
		DimensionLabels:   copyStringMap(assessmentDimensionLabels),
		CompletedAt:       result.CompletedAt,
	}, nil
}

func copyStringMap(source map[string]string) map[string]string {
	out := make(map[string]string, len(source))
	for key, value := range source {
		out[key] = value
	}
	return out
}

func assessmentDimensionIndex(dimension string) int {
	for index, value := range assessmentDimensions {
		if value == dimension {
			return index
		}
	}
	return len(assessmentDimensions)
}
