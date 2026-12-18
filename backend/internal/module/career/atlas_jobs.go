package career

import (
	"context"
	"sort"
	"strings"
	"unicode/utf8"
)

const maxNearbyJobs = 20

type jobNeighborhood struct {
	Version string `json:"version"`
	Center  job    `json:"center"`
	Nearby  []job  `json:"nearby"`
}

func titleKey(title string) string {
	return strings.ToLower(strings.ReplaceAll(strings.Join(strings.Fields(title), ""), "-", ""))
}

func (catalog *Catalog) rankExamples() {
	for id, group := range catalog.byRole {
		role := catalog.occupations[id]
		counts := make(map[string]int)
		for _, index := range group {
			counts[titleKey(catalog.jobs[index].Title)]++
		}
		scores := make(map[int]float64, len(group))
		valid := group[:0]
		for _, index := range group {
			title := catalog.jobs[index].Title
			key := titleKey(title)
			if key == "" || strings.Contains(key, "…") || strings.Contains(key, "...") {
				continue
			}
			valid = append(valid, index)
			score := float64(min(5, counts[key]))*0.1 - float64(utf8.RuneCountInString(title))*0.025
			if key == titleKey(role.Name) {
				score += 2
			}
			for _, code := range catalog.jobSkills[index] {
				score += role.Rates[code]
				if name := catalog.names[code]; name != "" && strings.Contains(key, titleKey(name)) {
					score += role.Rates[code]
				}
			}
			scores[index] = score
		}
		sort.SliceStable(valid, func(left, right int) bool {
			return scores[valid[left]] > scores[valid[right]]
		})
		catalog.byRole[id] = valid
	}
}

func (catalog *Catalog) centerJob(roleID, jobID string) (int, bool) {
	for _, index := range catalog.byRole[roleID] {
		if jobID == "" || catalog.jobs[index].ID == jobID {
			return index, true
		}
	}
	return 0, false
}

func (catalog *Catalog) expandJobs(ctx context.Context, center int) (jobNeighborhood, error) {
	selected := catalog.jobs[center]
	result := jobNeighborhood{Version: catalog.version, Center: selected, Nearby: []job{}}
	edges, err := catalog.incident(ctx, selected.Occupation)
	if err != nil {
		return result, err
	}
	weights := map[string]float64{selected.Occupation: 1}
	for _, link := range edges {
		other := link.Target
		if link.Target == selected.Occupation {
			other = link.Source
		} else if link.Source != selected.Occupation {
			continue
		}
		if _, exists := catalog.occupations[other]; exists && link.Weight > weights[other] {
			weights[other] = link.Weight
		}
	}
	skills := make(map[string]bool)
	for _, code := range catalog.jobSkills[center] {
		if catalog.occupations[selected.Occupation].Rates[code] > 0 {
			skills[code] = true
		}
	}
	type candidate struct {
		index int
		score float64
	}
	options := make([]candidate, 0, len(weights)*maxNearbyJobs)
	for id, weight := range weights {
		if err := ctx.Err(); err != nil {
			return result, err
		}
		group := catalog.byRole[id]
		for rank, index := range group {
			if index == center {
				continue
			}
			shared := 0
			named := 0
			key := titleKey(catalog.jobs[index].Title)
			for _, code := range catalog.jobSkills[index] {
				if skills[code] {
					shared++
					if strings.Contains(key, titleKey(code)) || (catalog.names[code] != "" && strings.Contains(key, titleKey(catalog.names[code]))) {
						named++
					}
				}
			}
			score := float64(shared) + float64(named)*0.75 + weight - float64(rank)/float64(len(group)) - float64(utf8.RuneCountInString(key))*0.016
			options = append(options, candidate{index, score})
		}
	}
	sort.Slice(options, func(left, right int) bool {
		first, second := options[left], options[right]
		if first.score == second.score {
			return first.index < second.index
		}
		return first.score > second.score
	})
	seen := map[string]bool{titleKey(selected.Title): true}
	for _, option := range options {
		post := catalog.jobs[option.index]
		key := titleKey(post.Title)
		if seen[key] {
			continue
		}
		seen[key] = true
		result.Nearby = append(result.Nearby, post)
		if len(result.Nearby) == maxNearbyJobs {
			break
		}
	}
	return result, nil
}
