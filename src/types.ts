import { Hono } from "hono";

export type Bindings = {
	WECOM_CORP_ID: string;
	WECOM_AGENT_ID: string;
	WECOM_CORP_SECRET: string;
	JWT_SECRET: string;
	OIDC_CLIENT_ID?: string;
	OIDC_CLIENT_SECRET?: string;
	WECOM_WEBHOOK_URL?: string;
	GITHUB_WEBHOOK_SECRET?: string;
};

export type App = Hono<{ Bindings: Bindings }>;
