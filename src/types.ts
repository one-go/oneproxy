export type Bindings = {
	WECOM_CORP_ID: string;
	WECOM_AGENT_ID: string;
	WECOM_CORP_SECRET: string;
	JWT_SECRET: string;
	OIDC_CLIENT_ID?: string;
	OIDC_CLIENT_SECRET?: string;
	OIDC_ISSUER?: string;
	WECOM_WEBHOOK_URL?: string;
	GITHUB_WEBHOOK_SECRET?: string;
	RSA_PRIVATE_KEY_JWK?: string;
	TAILSCALE_API_KEY?: string;
	TAILSCALE_TAILNET?: string;
};

export type AppEnv = { Bindings: Bindings };

const REQUIRED_ENV_VARS = [
	"WECOM_CORP_ID",
	"WECOM_AGENT_ID",
	"WECOM_CORP_SECRET",
	"JWT_SECRET",
] as const;

export function loadEnv(): Bindings {
	const missing = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
	if (missing.length > 0) {
		throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
	}

	return {
		WECOM_CORP_ID: process.env.WECOM_CORP_ID!,
		WECOM_AGENT_ID: process.env.WECOM_AGENT_ID!,
		WECOM_CORP_SECRET: process.env.WECOM_CORP_SECRET!,
		JWT_SECRET: process.env.JWT_SECRET!,
		OIDC_CLIENT_ID: process.env.OIDC_CLIENT_ID,
		OIDC_CLIENT_SECRET: process.env.OIDC_CLIENT_SECRET,
		OIDC_ISSUER: process.env.OIDC_ISSUER,
		WECOM_WEBHOOK_URL: process.env.WECOM_WEBHOOK_URL,
		GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET,
		RSA_PRIVATE_KEY_JWK: process.env.RSA_PRIVATE_KEY_JWK,
		TAILSCALE_API_KEY: process.env.TAILSCALE_API_KEY,
		TAILSCALE_TAILNET: process.env.TAILSCALE_TAILNET,
	};
}
