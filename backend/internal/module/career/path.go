package career

import "slices"

func (catalog *Catalog) shortestPath(start, goal string) []string {
	adjacent := make(map[string][]string)
	for _, link := range catalog.edges {
		if catalog.occupations[link.Source].ID == "" || catalog.occupations[link.Target].ID == "" {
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
