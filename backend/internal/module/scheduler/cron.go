package scheduler

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

type cronSpec struct {
	minutes [60]bool
	hours   [24]bool
	dom     [32]bool
	months  [13]bool
	dow     [7]bool
	domWild bool
	dowWild bool
}

// ParseCron parses a standard 5-field Cron expression (`min hour dom month dow`) or `@daily` / `@hourly` / `@weekly` / `@monthly`.
func ParseCron(expr string) (*cronSpec, error) {
	s := strings.TrimSpace(expr)
	switch strings.ToLower(s) {
	case "@hourly":
		s = "0 * * * *"
	case "@daily", "@midnight":
		s = "0 8 * * *"
	case "@weekly":
		s = "0 9 * * 1"
	case "@monthly":
		s = "0 9 1 * *"
	}

	fields := strings.Fields(s)
	if len(fields) != 5 {
		return nil, fmt.Errorf("Cron 表达式需为标准 5 段格式（分 时 日 月 周），当前为 %q", expr)
	}

	var spec cronSpec
	mins, _, err := parseCronField(fields[0], 0, 59, false)
	if err != nil {
		return nil, fmt.Errorf("分钟段错误: %v", err)
	}
	for k := range mins {
		spec.minutes[k] = true
	}

	hrs, _, err := parseCronField(fields[1], 0, 23, false)
	if err != nil {
		return nil, fmt.Errorf("小时段错误: %v", err)
	}
	for k := range hrs {
		spec.hours[k] = true
	}

	doms, domWild, err := parseCronField(fields[2], 1, 31, false)
	if err != nil {
		return nil, fmt.Errorf("日期段错误: %v", err)
	}
	spec.domWild = domWild
	for k := range doms {
		spec.dom[k] = true
	}

	mons, _, err := parseCronField(fields[3], 1, 12, false)
	if err != nil {
		return nil, fmt.Errorf("月份段错误: %v", err)
	}
	for k := range mons {
		spec.months[k] = true
	}

	dows, dowWild, err := parseCronField(fields[4], 0, 7, true)
	if err != nil {
		return nil, fmt.Errorf("星期段错误: %v", err)
	}
	spec.dowWild = dowWild
	for k := range dows {
		spec.dow[k%7] = true
	}

	return &spec, nil
}

// NextRunAfter computes the next execution timestamp strictly after `after` in `tz` (defaults to `Asia/Shanghai`).
func NextRunAfter(expr, tz string, after time.Time) (time.Time, error) {
	spec, err := ParseCron(expr)
	if err != nil {
		return time.Time{}, err
	}
	loc := time.Local
	if strings.TrimSpace(tz) != "" {
		if l, lErr := time.LoadLocation(strings.TrimSpace(tz)); lErr == nil {
			loc = l
		}
	}
	t := after.In(loc).Truncate(time.Minute).Add(time.Minute)
	deadline := t.AddDate(2, 0, 0)

	for t.Before(deadline) {
		if !spec.months[int(t.Month())] {
			t = time.Date(t.Year(), t.Month()+1, 1, 0, 0, 0, 0, loc)
			continue
		}
		if !spec.matchDay(t) {
			t = time.Date(t.Year(), t.Month(), t.Day()+1, 0, 0, 0, 0, loc)
			continue
		}
		if !spec.hours[t.Hour()] {
			t = time.Date(t.Year(), t.Month(), t.Day(), t.Hour()+1, 0, 0, 0, loc)
			continue
		}
		if !spec.minutes[t.Minute()] {
			t = t.Add(time.Minute)
			continue
		}
		return t, nil
	}
	return time.Time{}, fmt.Errorf("Cron 表达式 %q 在未来 2 年内无匹配触发时间", expr)
}

func (s *cronSpec) matchDay(t time.Time) bool {
	domMatch := s.dom[t.Day()]
	dowMatch := s.dow[int(t.Weekday())]
	if !s.domWild && !s.dowWild {
		return domMatch || dowMatch
	}
	return domMatch && dowMatch
}

func parseCronField(raw string, minVal, maxVal int, allowSevenSunday bool) (map[int]struct{}, bool, error) {
	raw = strings.TrimSpace(raw)
	isWild := raw == "*" || raw == "?"
	if raw == "?" {
		raw = "*"
	}
	set := make(map[int]struct{})
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			return nil, false, fmt.Errorf("空字段片段")
		}
		step := 1
		rangePart := part
		if idx := strings.IndexByte(part, '/'); idx >= 0 {
			st, err := strconv.Atoi(part[idx+1:])
			if err != nil || st <= 0 {
				return nil, false, fmt.Errorf("无效步长 %q", part)
			}
			step = st
			rangePart = part[:idx]
		}
		var lo, hi int
		if rangePart == "*" {
			lo = minVal
			hi = maxVal
			if allowSevenSunday && hi == 7 {
				hi = 6
			}
		} else if dash := strings.IndexByte(rangePart, '-'); dash >= 0 {
			a, err1 := strconv.Atoi(rangePart[:dash])
			b, err2 := strconv.Atoi(rangePart[dash+1:])
			if err1 != nil || err2 != nil || a < minVal || b > maxVal || a > b {
				return nil, false, fmt.Errorf("无效范围 %q", part)
			}
			lo, hi = a, b
		} else {
			v, err := strconv.Atoi(rangePart)
			if err != nil || v < minVal || v > maxVal {
				return nil, false, fmt.Errorf("超出范围的值 %q (%d..%d)", part, minVal, maxVal)
			}
			lo = v
			hi = v
			if strings.Contains(part, "/") {
				hi = maxVal
				if allowSevenSunday && hi == 7 {
					hi = 6
				}
			}
		}
		for v := lo; v <= hi; v += step {
			set[v] = struct{}{}
		}
	}
	if len(set) == 0 {
		return nil, false, fmt.Errorf("无匹配刻度")
	}
	return set, isWild, nil
}
