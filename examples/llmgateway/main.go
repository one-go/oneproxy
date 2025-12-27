package main

import (
	"log"
	"log/slog"
	"net"
	"os"
	"os/signal"
	"syscall"

	"github.com/fishioon/oneproxy"
	"github.com/fishioon/oneproxy/middleware/llmgateway"
)

func main() {
	// Create LLM gateway middleware with default providers
	llmMiddleware := llmgateway.NewLLMGatewayMiddleware(llmgateway.DefaultProviders())

	// Resolve TCP address
	addr, err := net.ResolveTCPAddr("tcp", "127.0.0.1:8080")
	if err != nil {
		log.Fatal(err)
	}

	// Create proxy configuration
	config := oneproxy.Config{
		ListenAddr:  addr,
		Middlewares: oneproxy.NewMiddlewareChain(llmMiddleware),
	}

	// Create and start proxy
	proxy := oneproxy.NewProxy(config)

	go func() {
		slog.Info("LLM Gateway proxy listening", "addr", addr)
		if err := proxy.Start(); err != nil {
			log.Fatal(err)
		}
	}()

	// Wait for interrupt signal
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	<-sigCh

	slog.Info("Shutting down...")
	proxy.Close()
}
