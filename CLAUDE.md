# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

WeCom (企业微信) OAuth server for enterprise authentication.

## Commands

- `npm run check` - Run TypeScript type checking
- `npm run dev` - Start development server with hot reload

## Architecture

- `src/server.ts` - Main server with homepage and dashboard
- `src/oidc.ts` - OIDC/OAuth routes (authorize, callback, token, userinfo, .well-known endpoints)

## Environment Variables

- `WECOM_CORP_ID` - Enterprise ID
- `WECOM_AGENT_ID` - Application Agent ID
- `WECOM_CORP_SECRET` - Application Secret
- `JWT_SECRET` - Secret for signing JWT tokens
- `OIDC_CLIENT_ID` - (Optional) OIDC client ID for third-party services like Tailscale
- `OIDC_CLIENT_SECRET` - (Optional) OIDC client secret
- `RSA_PRIVATE_KEY_JWK` - (Required in production) RSA private key in JWK format for signing OIDC id_tokens

## Coding Conventions

- TypeScript with tabs for indentation
- No linter/formatter configured; rely on `tsc`
