# LLM Gateway Middleware

A middleware for oneproxy that routes LLM API requests to different providers based on model names.

## Features

- Routes requests to appropriate LLM providers based on model name prefixes
- Supports OpenAI, Anthropic, Google Gemini, and custom providers
- No API format translation - passes requests through to the target provider
- Simple prefix-based routing (e.g., `gpt-*` → OpenAI, `claude-*` → Anthropic)

## Usage

### Basic Example

```go
package main

import (
    "log"
    "net"

    "github.com/fishioon/oneproxy"
    "github.com/fishioon/oneproxy/middleware/llmgateway"
)

func main() {
    // Create middleware with default providers
    llmMiddleware := llmgateway.NewLLMGatewayMiddleware(llmgateway.DefaultProviders())

    addr, _ := net.ResolveTCPAddr("tcp", "127.0.0.1:8080")

    config := oneproxy.Config{
        ListenAddr:  addr,
        Middlewares: oneproxy.NewMiddlewareChain(llmMiddleware),
    }

    proxy := oneproxy.NewProxy(config)
    proxy.Start()
}
```

### Custom Providers

```go
providers := []llmgateway.Provider{
    {Name: "gpt-", BaseURL: "https://api.openai.com"},
    {Name: "claude-", BaseURL: "https://api.anthropic.com"},
    {Name: "custom-", BaseURL: "https://your-custom-api.com"},
}

llmMiddleware := llmgateway.NewLLMGatewayMiddleware(providers)
```

## Default Providers

The middleware includes these default providers:

- `gpt-*` → `https://api.openai.com`
- `claude-*` → `https://api.anthropic.com`
- `gemini-*` → `https://generativelanguage.googleapis.com`

## How It Works

1. Intercepts POST requests to `/chat/completions` endpoints
2. Parses the request body to extract the `model` field
3. Matches the model name against provider prefixes
4. Rewrites the request URL to point to the appropriate provider
5. Forwards the request to the target provider

## Running the Example

```bash
cd examples/llmgateway
go build
./llmgateway
```

The proxy will listen on `127.0.0.1:8080`. Configure your LLM client to use this as the proxy server.
