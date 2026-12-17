package career

import (
	"encoding/json"
	"regexp"
	"strings"
	"unicode/utf8"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"github.com/gin-gonic/gin"
)

type chatStream struct{ request *gin.Context }

func (stream *chatStream) send(event gin.H) error {
	if stream == nil {
		return nil
	}
	request := stream.request
	if err := request.Request.Context().Err(); err != nil {
		return err
	}
	if !request.Writer.Written() {
		request.Header("Content-Type", "text/event-stream; charset=utf-8")
		request.Header("Cache-Control", "no-store, no-transform")
		request.Header("X-Accel-Buffering", "no")
	}
	payload, err := json.Marshal(event)
	if err != nil {
		return err
	}
	if _, err = request.Writer.WriteString("data: " + string(payload) + "\n\n"); err != nil {
		return err
	}
	request.Writer.Flush()
	return nil
}

func finishChatStream(request *gin.Context, result any, err error) {
	stream := chatStream{request: request}
	if err == nil {
		_ = stream.send(gin.H{"type": "done", "chat": result})
		return
	}
	failure, ok := err.(*errs.Error)
	if !ok {
		failure = errs.New(500, 50000, "err.internal", "请求失败", nil)
	}
	_ = stream.send(gin.H{"type": "error", "code": failure.Code, "err_key": failure.ErrKey, "params": failure.Params})
}

var answerPrefix = regexp.MustCompile(`^\s*\{\s*"answer"\s*:\s*"`)

type answerDecoder struct {
	pending         string
	started, closed bool
	size            int
	emit            func(string) error
}

func (decoder *answerDecoder) push(chunk string) error {
	if decoder.closed {
		return nil
	}
	decoder.pending += chunk
	if !decoder.started {
		prefix := answerPrefix.FindStringIndex(decoder.pending)
		if prefix == nil {
			if len(decoder.pending) > 128 {
				decoder.closed = true
			}
			return nil
		}
		decoder.started = true
		decoder.pending = decoder.pending[prefix[1]:]
	}
	raw := decoder.pending
	end := 0
	for end < len(raw) {
		if raw[end] == '"' {
			decoder.closed = true
			break
		}
		if raw[end] == '\\' {
			if end+1 >= len(raw) {
				break
			}
			if raw[end+1] == 'u' {
				if end+6 > len(raw) {
					break
				}
				if strings.ContainsAny(raw[end+2:end+3], "dD") && strings.ContainsAny(raw[end+3:end+4], "89AaBb") {
					if end+12 > len(raw) {
						break
					}
					if raw[end+6:end+8] != `\u` {
						return invalidDecision()
					}
					end += 6
				}
				end += 6
			} else {
				end += 2
			}
			continue
		}
		if !utf8.FullRuneInString(raw[end:]) {
			break
		}
		_, width := utf8.DecodeRuneInString(raw[end:])
		end += width
	}
	if end == 0 {
		return nil
	}
	var text string
	if json.Unmarshal([]byte(`"`+raw[:end]+`"`), &text) != nil {
		return invalidDecision()
	}
	decoder.pending = raw[end:]
	decoder.size += utf8.RuneCountInString(text)
	if decoder.size > 6000 {
		return invalidDecision()
	}
	return decoder.emit(text)
}
