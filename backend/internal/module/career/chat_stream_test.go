package career

import (
	"errors"
	"strings"
	"testing"
)

func TestAnswerDecoderBoundaries(t *testing.T) {
	for raw, want := range map[string]string{
		` { "answer" : "## 标题\n**内容**\n\"示例\"\\\u4e2d\ud83d\ude80" }`: "## 标题\n**内容**\n\"示例\"\\中🚀",
		`{"tool":"search_jobs","query":"数据"}`:                         "",
		`{"reasoning":"hidden","answer":"ignored"}`:                   "",
		`{"answer":"text","query":"not emitted"}`:                     "text",
	} {
		for width := 1; width <= len(raw); width++ {
			var body strings.Builder
			decoder := answerDecoder{emit: func(text string) error { body.WriteString(text); return nil }}
			for start := 0; start < len(raw); start += width {
				if err := decoder.push(raw[start:min(start+width, len(raw))]); err != nil {
					t.Fatal(err)
				}
			}
			if body.String() != want {
				t.Fatalf("chunk width %d: got %q, want %q", width, body.String(), want)
			}
		}
	}
}

func TestAnswerDecoderFailure(t *testing.T) {
	for _, raw := range []string{`{"answer":"\z"}`, `{"answer":"` + strings.Repeat("字", 6001) + `"}`} {
		decoder := answerDecoder{emit: func(string) error { t.Fatal("unexpected output"); return nil }}
		if decoder.push(raw) == nil {
			t.Fatal("invalid output accepted")
		}
	}
	stopped := errors.New("stream closed")
	decoder := answerDecoder{emit: func(string) error { return stopped }}
	if !errors.Is(decoder.push(`{"answer":"partial`), stopped) {
		t.Fatal("stream write error ignored")
	}
}
