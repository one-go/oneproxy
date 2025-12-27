// Package logging provides a middleware for logging HTTP requests and responses.
package logging

import (
	"log/slog"
	"time"

	"github.com/fishioon/oneproxy"
)

// LoggingMiddleware logs request and response details.
type LoggingMiddleware struct{}

// NewLoggingMiddleware creates a new logging middleware.
func NewLoggingMiddleware() *LoggingMiddleware {
	return &LoggingMiddleware{}
}

// OnRequest logs the incoming request and records start time.
func (m *LoggingMiddleware) OnRequest(session *oneproxy.Session) bool {
	req := session.Request()
	slog.Info("request", "method", req.Method, "url", req.URL.String(), "id", session.ID())
	session.SetProp("start_time", time.Now())
	return true
}

// OnResponse logs the response with duration.
func (m *LoggingMiddleware) OnResponse(session *oneproxy.Session) {
	resp := session.Response()
	if resp == nil {
		return
	}

	if startTime, ok := session.GetProp("start_time"); ok {
		duration := time.Since(startTime.(time.Time))
		slog.Info("response", "status", resp.StatusCode, "duration", duration, "id", session.ID())
	}
}
