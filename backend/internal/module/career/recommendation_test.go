package career

import (
	"math"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
)

func almostEqual(left, right float64) bool {
	return math.Abs(left-right) < 1e-6
}

func TestInterestReliability(t *testing.T) {
	if got := interestProfileReliability(map[string]float64{
		"R": 0.75, "I": 0.75, "A": 0.75, "S": 0.75, "E": 0.75, "C": 0.75,
	}); got != 0 {
		t.Fatalf("flat scores must have zero reliability, got %v", got)
	}
	varied := map[string]float64{
		"R": 0.2, "I": 0.9, "A": 0.3, "S": 0.7, "E": 0.5, "C": 0.1,
	}
	if got := interestProfileReliability(varied); got <= 0 {
		t.Fatalf("varied scores should have positive reliability, got %v", got)
	}
	if got := interestProfileReliability(map[string]float64{"R": 0.5}); got != 0 {
		t.Fatalf("missing dimensions must yield zero reliability, got %v", got)
	}
}

func TestRecommendationModeWeights(t *testing.T) {
	mode, weights := recommendationMode(true, true, 1)
	if mode != "full" {
		t.Fatalf("mode = %s", mode)
	}
	if !almostEqual(weights["skill"], 0.60) ||
		!almostEqual(weights["interest"], 0.25) ||
		!almostEqual(weights["preference"], 0.15) {
		t.Fatalf("unexpected full weights: %+v", weights)
	}

	mode, weights = recommendationMode(true, true, 0.5)
	if mode != "full" {
		t.Fatalf("mode = %s", mode)
	}
	if weights["interest"] >= 0.25 {
		t.Fatalf("interest weight should be reduced: %+v", weights)
	}
	if !almostEqual(weights["skill"]+weights["interest"]+weights["preference"], 1) {
		t.Fatalf("weights must sum to one: %+v", weights)
	}

	_, weights = recommendationMode(true, false, 0)
	if !almostEqual(weights["skill"], 0.80) || !almostEqual(weights["preference"], 0.20) {
		t.Fatalf("unexpected skills-only weights: %+v", weights)
	}
}

func TestJobMatchesPreferences(t *testing.T) {
	educationRank := 2
	job := &catalog.Job{
		Title:            "后端开发实习生",
		RecruitmentTypes: []string{"实习"},
		GraduationYears:  []string{"27届"},
		EducationRank:    &educationRank,
		Cities:           []string{"北京市", "上海市"},
	}
	profile := &Profile{
		Education:       "本科",
		GraduationYear:  "2027",
		TargetJobTypes:  []string{"实习"},
		PreferredCities: []string{"北京"},
	}
	if !jobMatchesPreferences(job, profile) {
		t.Fatal("job should match the student's internship preferences")
	}

	profile.TargetJobTypes = []string{"校招"}
	if jobMatchesPreferences(job, profile) {
		t.Fatal("campus-only preference must reject an internship-only job")
	}
	profile.TargetJobTypes = []string{"实习"}

	profile.PreferredCities = []string{"深圳"}
	if jobMatchesPreferences(job, profile) {
		t.Fatal("city preference must reject a non-overlapping city")
	}
	profile.PreferredCities = []string{"北京"}

	profile.Education = "大专"
	if jobMatchesPreferences(job, profile) {
		t.Fatal("bachelor requirement must reject an associate-degree student")
	}
	profile.Education = "本科"

	profile.GraduationYear = "2026"
	if jobMatchesPreferences(job, profile) {
		t.Fatal("graduation year must reject a non-matching class")
	}
}

func TestWeightedRecommendationScore(t *testing.T) {
	skill, interest, preference := 80.0, 60.0, 40.0
	score := weightedRecommendationScore(
		map[string]float64{"skill": 0.6, "interest": 0.25, "preference": 0.15},
		&skill, &interest, &preference, nil,
	)
	if !almostEqual(score, 0.6*0.8+0.25*0.6+0.15*0.4) {
		t.Fatalf("unexpected score: %v", score)
	}
}

func TestAssessmentQuestionsHaveSixItemsPerDimension(t *testing.T) {
	questions := AssessmentQuestions().Questions
	counts := map[string]int{}
	for _, question := range questions {
		counts[question.Dimension]++
	}
	if len(questions) != 36 {
		t.Fatalf("expected 36 questions, got %d", len(questions))
	}
	for _, dimension := range assessmentDimensions {
		if counts[dimension] != 6 {
			t.Fatalf("dimension %s has %d questions", dimension, counts[dimension])
		}
	}
}
