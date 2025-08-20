import { Hono } from "hono";
import { html } from "hono/html";
import { auth } from "./auth.js";
import { webhook } from "./webhook.js";

const port = parseInt(process.env.PORT || "3000", 10);

const requiredEnvVars = ["WECOM_CORP_ID", "WECOM_AGENT_ID", "WECOM_CORP_SECRET", "JWT_SECRET"];
for (const envVar of requiredEnvVars) {
	if (!process.env[envVar]) {
		console.error(`Missing required environment variable: ${envVar}`);
		process.exit(1);
	}
}

const app = new Hono();

// Homepage
app.get("/", (c) => {
	return c.html(html`
		<!DOCTYPE html>
		<html lang="zh-CN">
		<head>
			<meta charset="UTF-8">
			<meta name="viewport" content="width=device-width, initial-scale=1.0">
			<title>私云助理</title>
			<style>
				* { margin: 0; padding: 0; box-sizing: border-box; }
				body {
					font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", sans-serif;
					min-height: 100vh;
					background: #fbfbfd;
					color: #1d1d1f;
					-webkit-font-smoothing: antialiased;
				}
				.hero {
					min-height: 100vh;
					display: flex;
					flex-direction: column;
					align-items: center;
					justify-content: center;
					padding: 0 24px;
				}
				h1 {
					font-size: 56px;
					font-weight: 600;
					letter-spacing: -0.015em;
					margin-bottom: 12px;
					background: linear-gradient(90deg, #1d1d1f 0%, #424245 100%);
					-webkit-background-clip: text;
					-webkit-text-fill-color: transparent;
					background-clip: text;
				}
				.subtitle {
					font-size: 21px;
					font-weight: 400;
					color: #86868b;
					margin-bottom: 40px;
					max-width: 500px;
					text-align: center;
					line-height: 1.4;
				}
				.login-btn {
					display: inline-block;
					padding: 18px 32px;
					background: #0071e3;
					color: #fff;
					text-decoration: none;
					border-radius: 980px;
					font-size: 17px;
					font-weight: 400;
					transition: background 0.3s;
				}
				.login-btn:hover {
					background: #0077ed;
				}
				.footer {
					position: absolute;
					bottom: 40px;
					font-size: 12px;
					color: #86868b;
				}
			</style>
		</head>
		<body>
			<div class="hero">
				<h1>私云助理</h1>
				<p class="subtitle">企业智能服务平台</p>
				<a href="/auth/authorize" class="login-btn">使用企业微信登录</a>
			</div>
			<div class="footer">安全认证由企业微信提供</div>
		</body>
		</html>
	`);
});

// Dashboard
app.get("/dashboard", (c) => {
	return c.html(html`
		<!DOCTYPE html>
		<html lang="zh-CN">
		<head>
			<meta charset="UTF-8">
			<meta name="viewport" content="width=device-width, initial-scale=1.0">
			<title>私云助理 - 控制台</title>
			<style>
				* { margin: 0; padding: 0; box-sizing: border-box; }
				body {
					font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
					min-height: 100vh;
					background: #fbfbfd;
					color: #1d1d1f;
					display: flex;
					align-items: center;
					justify-content: center;
				}
				.container { text-align: center; }
				h1 { font-size: 32px; font-weight: 600; margin-bottom: 16px; }
				p { color: #86868b; margin-bottom: 24px; }
				.logout-btn {
					padding: 12px 24px;
					background: #f5f5f7;
					color: #1d1d1f;
					text-decoration: none;
					border-radius: 980px;
					font-size: 15px;
				}
				.logout-btn:hover { background: #e8e8ed; }
			</style>
		</head>
		<body>
			<div class="container">
				<h1>登录成功</h1>
				<p>欢迎使用私云助理</p>
				<a href="/auth/logout" class="logout-btn">退出登录</a>
			</div>
		</body>
		</html>
	`);
});

// WebFinger for service discovery
app.get("/.well-known/webfinger", (c) => {
	const resource = c.req.query("resource");
	if (!resource) {
		return c.json({ error: "Missing resource parameter" }, 400);
	}

	const url = new URL(c.req.url);
	const issuerUrl = `https://${url.host}`;

	return c.json({
		subject: resource,
		links: [
			{
				rel: "http://openid.net/specs/connect/1.0/issuer",
				href: issuerUrl,
			},
			{
				rel: "authorization_endpoint",
				href: `${issuerUrl}/auth/authorize`,
			},
		],
	}, 200, {
		"Content-Type": "application/jrd+json",
		"Access-Control-Allow-Origin": "*",
	});
});

// Mount auth routes
app.route("/auth", auth);

// Mount webhook routes
app.route("/webhook", webhook);

console.log(`Starting server on port ${port}...`);
export default {
	port,
	fetch: app.fetch,
};
