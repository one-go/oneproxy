# CLAUDE.md
每次改动仅修改一个模块，如果涉及多个模块，请拆分为多个 PR。

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

WeCom (企业微信) OAuth server for enterprise authentication.

## Commands

- `npm run check` - Run TypeScript type checking
- `npm run dev` - Start development server with hot reload

## Architecture

- `src/index.ts` - Main server entry point, route mounting
- `src/oidc.ts` - OIDC/OAuth routes (authorize, callback, token, userinfo, .well-known endpoints)
- `src/user.ts` - User routes (profile page, logout, Tailscale authkey generation)
- `src/tailscale.ts` - Tailscale API integration
- `src/webhook.ts` - Webhook handlers

## Environment Variables

- `WECOM_CORP_ID` - Enterprise ID
- `WECOM_AGENT_ID` - Application Agent ID
- `WECOM_CORP_SECRET` - Application Secret
- `JWT_SECRET` - Secret for signing JWT tokens
- `OIDC_CLIENT_ID` - (Optional) OIDC client ID for third-party services like Tailscale
- `OIDC_CLIENT_SECRET` - (Optional) OIDC client secret
- `RSA_PRIVATE_KEY_JWK` - (Required in production) RSA private key in JWK format for signing OIDC id_tokens
- `TAILSCALE_API_KEY` - (Optional) Tailscale API key for generating authkeys
- `TAILSCALE_TAILNET` - (Optional) Tailscale tailnet name (e.g., "example.com" or organization name)

## Coding Conventions

- TypeScript with tabs for indentation
- No linter/formatter configured; rely on `tsc`
