// Package header provides middleware to add or modify HTTP headers in requests and responses.
package header

import (
	"github.com/fishioon/oneproxy"
)

// HeaderMiddleware adds or modifies headers in requests and responses.
type HeaderMiddleware struct {
	RequestHeaders  map[string]string
	ResponseHeaders map[string]string
}

// NewHeaderMiddleware creates a new header middleware.
func NewHeaderMiddleware(reqHeaders, respHeaders map[string]string) *HeaderMiddleware {
	return &HeaderMiddleware{
		RequestHeaders:  reqHeaders,
		ResponseHeaders: respHeaders,
	}
}

// OnRequest adds headers to the request.
func (m *HeaderMiddleware) OnRequest(session *oneproxy.Session) bool {
	req := session.Request()
	for k, v := range m.RequestHeaders {
		req.Header.Set(k, v)
	}
	return true
}

// OnResponse adds headers to the response.
func (m *HeaderMiddleware) OnResponse(session *oneproxy.Session) {
	resp := session.Response()
	if resp != nil {
		for k, v := range m.ResponseHeaders {
			resp.Header.Set(k, v)
		}
	}
}
