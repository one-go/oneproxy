package oneproxy

import (
	"crypto/tls"
	"net"

	"github.com/fishioon/oneproxy/mitm"
)

// Middleware defines the interface for request/response middleware.
type Middleware interface {
	// OnRequest is called before the request is sent to the remote server.
	// Return the modified request and optionally a response to short-circuit.
	OnRequest(session *Session) bool

	// OnResponse is called after receiving the response from the remote server.
	// Return the modified response.
	OnResponse(session *Session)
}

// Config is the configuration of the Proxy.
type Config struct {
	// ListenAddr is the TCP address the proxy should listen to.
	ListenAddr *net.TCPAddr

	// TLSConfig is a *tls.Config to use for the HTTP over TLS proxy. If not set
	// the proxy will work as a simple plain HTTP proxy.
	TLSConfig *tls.Config

	// Username is the username to be used in the "Proxy-Authorization" header.
	Username string

	// Password is the password to be used in the "Proxy-Authorization" header.
	Password string

	// MITMConfig defines the MITM configuration of the proxy. If it is not set
	// MITM won't be enabled for this proxy instance.
	MITMConfig *mitm.Config

	// MITMExceptions is a list of hostnames for which MITM will be disabled.
	MITMExceptions []string

	// APIHost is a name of the oneproxy API hostname. If it is not set, the
	// API won't be exposed via HTTP.
	//
	// Here are the methods exposed:
	//   1. apihost/cert.crt - serves the authority cert if MITMConfig is
	//   configured.
	APIHost string

	// Middlewares is a chain of middleware to be executed for each request/response.
	Middlewares []Middleware
}
