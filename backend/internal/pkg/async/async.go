package async

import (
	"context"
	"log/slog"
	"runtime/debug"
)

// Go launches a supervised background goroutine with panic recovery and structured logging.
// Direct `go func()` is forbidden in business modules by CI AST gate.
func Go(ctx context.Context, taskName string, fn func(ctx context.Context)) {
	go func() {
		defer func() {
			if r := recover(); r != nil {
				slog.ErrorContext(ctx, "background task panicked",
					slog.String("task", taskName),
					slog.Any("panic", r),
					slog.String("stack", string(debug.Stack())),
				)
			}
		}()
		fn(ctx)
	}()
}
