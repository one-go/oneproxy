// Package llmgateway provides middleware to route LLM API requests to different providers.
package llmgateway

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/fishioon/oneproxy"
)

// Provider represents an LLM API provider configuration.
type Provider struct {
	Name    string
	BaseURL string
}

// LLMGatewayMiddleware routes LLM API requests based on model names.
type LLMGatewayMiddleware struct {
	providers map[string]Provider
}

// NewLLMGatewayMiddleware creates a new LLM gateway middleware.
func NewLLMGatewayMiddleware(providers []Provider) *LLMGatewayMiddleware {
	m := &LLMGatewayMiddleware{
		providers: make(map[string]Provider),
	}
	for _, p := range providers {
		m.providers[p.Name] = p
	}
	return m
}

// OnRequest routes the request to the appropriate provider based on model name.
func (m *LLMGatewayMiddleware) OnRequest(session *oneproxy.Session) bool {
	req := session.Request()

	// Only process POST requests to chat/completions endpoints
	if req.Method != http.MethodPost || !strings.Contains(req.URL.Path, "/chat/completions") {
		return true
	}

	// Read and parse request body
	body, err := io.ReadAll(req.Body)
	if err != nil {
		return true
	}
	req.Body.Close()

	var reqData map[string]any
	if err := json.Unmarshal(body, &reqData); err != nil {
		req.Body = io.NopCloser(bytes.NewReader(body))
		return true
	}

	// Extract model name
	model, ok := reqData["model"].(string)
	if !ok {
		req.Body = io.NopCloser(bytes.NewReader(body))
		return true
	}

	// Determine provider based on model prefix
	var provider *Provider
	for prefix, p := range m.providers {
		if strings.HasPrefix(model, prefix) {
			provider = &p
			break
		}
	}

	if provider == nil {
		req.Body = io.NopCloser(bytes.NewReader(body))
		return true
	}

	// Parse provider base URL
	targetURL, err := url.Parse(provider.BaseURL)
	if err != nil {
		req.Body = io.NopCloser(bytes.NewReader(body))
		return true
	}

	// Modify request to point to provider
	req.URL.Scheme = targetURL.Scheme
	req.URL.Host = targetURL.Host
	req.Host = targetURL.Host

	// Preserve the original path or use provider's path
	if targetURL.Path != "" && targetURL.Path != "/" {
		req.URL.Path = targetURL.Path + req.URL.Path
	}

	// Restore body
	req.Body = io.NopCloser(bytes.NewReader(body))
	req.ContentLength = int64(len(body))

	return true
}

// OnResponse passes through the response unchanged.
func (m *LLMGatewayMiddleware) OnResponse(session *oneproxy.Session) {
	// No response processing needed
}

// DefaultProviders returns common LLM provider configurations.
func DefaultProviders() []Provider {
	return []Provider{
		{Name: "gpt-", BaseURL: "https://api.openai.com"},
		{Name: "claude-", BaseURL: "https://api.anthropic.com"},
		{Name: "gemini-", BaseURL: "https://generativelanguage.googleapis.com"},
	}
}
