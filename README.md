# OneAuth

WeCom (企业微信) OAuth server with GitHub webhook integration, powered by Bun + Hono.

## Features

- WeCom OAuth login (QR code for desktop, OAuth2 for WeCom client)
- JWT session management
- GitHub webhook → WeCom notification
- WebFinger service discovery

## Production Deployment

```bash
# Clone and configure
cp .env.example .env
# Edit .env with your credentials

# Start with auto HTTPS
docker compose up -d
```

Caddy automatically obtains and renews Let's Encrypt certificates.

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `DOMAIN` | Yes | Domain for SSL certificate |
| `WECOM_CORP_ID` | Yes | WeCom Corp ID |
| `WECOM_AGENT_ID` | Yes | WeCom Agent ID |
| `WECOM_CORP_SECRET` | Yes | WeCom Corp Secret |
| `JWT_SECRET` | Yes | Secret for signing JWT tokens |
| `GITHUB_WEBHOOK_SECRET` | No | GitHub webhook secret for signature verification |
| `WECOM_WEBHOOK_URL` | No | WeCom robot webhook URL for notifications |

## Local Development

```bash
bun install
bun dev
```

## API Endpoints

### Auth

- `GET /auth/authorize` - Start OAuth flow (supports `redirect_uri` parameter)
- `GET /auth/callback` - OAuth callback
- `GET /auth/logout` - Clear session

### Webhook

- `POST /webhook/github` - GitHub webhook receiver

### Discovery

- `GET /.well-known/webfinger` - WebFinger endpoint

## GitHub Webhook Setup

1. Go to repository Settings → Webhooks → Add webhook
2. Payload URL: `https://your-domain/webhook/github`
3. Content type: `application/json`
4. Secret: Same as `GITHUB_WEBHOOK_SECRET`
5. Events: Select `Workflow runs`

CI success/failure will be notified to WeCom robot.
