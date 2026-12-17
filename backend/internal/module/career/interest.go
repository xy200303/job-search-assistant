package career

import "math"

var interestDimensionOrder = []string{"R", "I", "A", "S", "E", "C"}

// 类别到霍兰德六维的初始映射。它是系统假设，不是对从业者的测量结果。
var categoryInterestWeights = map[string][6]float64{
	"人工智能":   {0.25, 0.80, 0.10, 0.15, 0.20, 0.15},
	"编程语言":   {0.30, 0.65, 0.10, 0.15, 0.20, 0.30},
	"软件开发":   {0.25, 0.75, 0.15, 0.20, 0.20, 0.25},
	"数据与统计":  {0.20, 0.70, 0.15, 0.20, 0.20, 0.50},
	"数据库":    {0.20, 0.45, 0.05, 0.15, 0.20, 0.60},
	"办公软件":   {0.10, 0.20, 0.10, 0.25, 0.20, 0.65},
	"设计与创意":  {0.20, 0.20, 0.90, 0.25, 0.30, 0.15},
	"工程与制造":  {0.80, 0.50, 0.15, 0.20, 0.20, 0.25},
	"电气与电子":  {0.75, 0.55, 0.10, 0.15, 0.20, 0.20},
	"土木与建筑":  {0.75, 0.40, 0.15, 0.20, 0.25, 0.30},
	"财务与金融":  {0.10, 0.35, 0.10, 0.25, 0.40, 0.80},
	"市场与销售":  {0.15, 0.20, 0.35, 0.45, 0.85, 0.20},
	"运营与客户":  {0.10, 0.25, 0.30, 0.60, 0.50, 0.40},
	"人力资源":   {0.10, 0.25, 0.15, 0.80, 0.40, 0.35},
	"行政与法务":  {0.10, 0.30, 0.10, 0.40, 0.30, 0.75},
	"供应链与采购": {0.30, 0.25, 0.10, 0.30, 0.45, 0.60},
	"医疗与健康":  {0.35, 0.50, 0.15, 0.70, 0.20, 0.35},
	"教育与培训":  {0.15, 0.35, 0.35, 0.80, 0.25, 0.20},
	"产品与项目":  {0.25, 0.50, 0.25, 0.35, 0.55, 0.35},
	"运维与网络":  {0.50, 0.40, 0.10, 0.15, 0.20, 0.55},
	"行业知识":   {0.20, 0.45, 0.10, 0.25, 0.45, 0.35},
	"企业系统":   {0.10, 0.25, 0.05, 0.25, 0.25, 0.75},
}

func occupationInterestProfile(categoryRates map[string]float64) []float64 {
	values := make([]float64, len(interestDimensionOrder))
	for category, rate := range categoryRates {
		weights, ok := categoryInterestWeights[category]
		if !ok {
			continue
		}
		for index := range values {
			values[index] += rate * weights[index]
		}
	}
	return normalizeVector(values)
}

func userInterestProfile(scores map[string]float64) []float64 {
	values := make([]float64, len(interestDimensionOrder))
	for index, dimension := range interestDimensionOrder {
		values[index] = scores[dimension]
	}
	return normalizeVector(values)
}

func normalizeVector(values []float64) []float64 {
	var sumSquares float64
	for _, value := range values {
		sumSquares += value * value
	}
	if sumSquares <= 0 {
		return nil
	}
	norm := math.Sqrt(sumSquares)
	out := make([]float64, len(values))
	for index, value := range values {
		out[index] = value / norm
	}
	return out
}

func cosineSimilarity(left, right []float64) float64 {
	if len(left) == 0 || len(left) != len(right) {
		return 0
	}
	var dot, leftNorm, rightNorm float64
	for index := range left {
		dot += left[index] * right[index]
		leftNorm += left[index] * left[index]
		rightNorm += right[index] * right[index]
	}
	if leftNorm <= 0 || rightNorm <= 0 {
		return 0
	}
	return dot / (math.Sqrt(leftNorm) * math.Sqrt(rightNorm))
}
