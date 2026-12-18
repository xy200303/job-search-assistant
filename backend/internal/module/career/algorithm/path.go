package algorithm

import (
	"slices"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/network"
)

func ShortestPath(start, goal string, edges []network.Edge, exists func(string) bool) []string {
	if !exists(start) || !exists(goal) {
		return []string{}
	}
	adjacent := make(map[string][]string)
	for _, link := range edges {
		if !exists(link.Source) || !exists(link.Target) {
			continue
		}
		adjacent[link.Source] = append(adjacent[link.Source], link.Target)
		adjacent[link.Target] = append(adjacent[link.Target], link.Source)
	}
	parent := map[string]string{start: ""}
	queue := []string{start}
	for len(queue) > 0 {
		current := queue[0]
		queue = queue[1:]
		if current == goal {
			path := []string{}
			for current != "" {
				path = append(path, current)
				current = parent[current]
			}
			slices.Reverse(path)
			return path
		}
		for _, next := range adjacent[current] {
			if _, seen := parent[next]; !seen {
				parent[next] = current
				queue = append(queue, next)
			}
		}
	}
	return []string{}
}
