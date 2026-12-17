package bind

import "strings"

var likeEscaper = strings.NewReplacer(
	`\`, `\\`,
	`%`, `\%`,
	`_`, `\_`,
)

// Like escapes SQL LIKE wildcards and wraps the term for safe substring matching.
func Like(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "%"
	}
	return "%" + likeEscaper.Replace(trimmed) + "%"
}
