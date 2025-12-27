package main

import (
	"flag"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"

	"github.com/fishioon/oneproxy"
)

func main() {
	host := flag.String("host", "127.0.0.1:9981", "proxy listen port")
	verbose := flag.Bool("v", false, "enable verbose logging")
	flag.Parse()
	if *verbose {
		slog.SetLogLoggerLevel(slog.LevelDebug)
	}

	net.SplitHostPort(*host)
	addr, err := net.ResolveTCPAddr("tcp", *host)
	if err != nil {
		slog.Error("Invalid listen address", "err", err)
		return
	}

	proxy := oneproxy.NewProxy(oneproxy.Config{
		ListenAddr: addr,
	})

	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("OneProxy is running"))
	})

	if err = proxy.Start(); err != nil {
		slog.Error("proxy start failed", "err", err)
	}

	slog.Info("Proxy started on", "host", *host)

	signalChannel := make(chan os.Signal, 1)
	signal.Notify(signalChannel, syscall.SIGINT, syscall.SIGTERM)
	<-signalChannel

	proxy.Close()
}
