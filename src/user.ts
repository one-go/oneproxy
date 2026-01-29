import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { verify } from "hono/jwt";
import type { AppEnv } from "./types";
import { createTailscaleAuthKey } from "./tailscale";

export function createUserRoutes() {
	const user = new Hono<AppEnv>();

	// User profile page
	user.get("/profile", async (c) => {
		const jwtSecret = c.env.JWT_SECRET;
		const token = getCookie(c, "token");

		if (!token) {
			return c.redirect("/auth/authorize");
		}

		try {
			const payload = await verify(token, jwtSecret, "HS256") as { sub: string; email: string; name: string };

			return c.html(`<!DOCTYPE html>
<html lang="zh-CN">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>个人中心 - 私云助理</title>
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
			padding: 20px;
		}
		.card {
			background: white;
			border-radius: 18px;
			padding: 40px;
			max-width: 420px;
			width: 100%;
			box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06);
		}
		.avatar {
			width: 80px;
			height: 80px;
			background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
			border-radius: 50%;
			display: flex;
			align-items: center;
			justify-content: center;
			margin: 0 auto 24px;
			font-size: 32px;
			color: white;
			font-weight: 600;
		}
		h1 {
			font-size: 24px;
			font-weight: 600;
			text-align: center;
			margin-bottom: 8px;
		}
		.subtitle {
			color: #86868b;
			text-align: center;
			margin-bottom: 32px;
			font-size: 15px;
		}
		.info-section {
			background: #f5f5f7;
			border-radius: 12px;
			padding: 20px;
			margin-bottom: 24px;
		}
		.info-item {
			display: flex;
			justify-content: space-between;
			align-items: center;
			padding: 12px 0;
			border-bottom: 1px solid #e8e8ed;
		}
		.info-item:last-child {
			border-bottom: none;
		}
		.info-label {
			color: #86868b;
			font-size: 14px;
		}
		.info-value {
			font-weight: 500;
			font-size: 14px;
			word-break: break-all;
			text-align: right;
			max-width: 60%;
		}
		.btn {
			display: block;
			width: 100%;
			padding: 14px 24px;
			background: #f5f5f7;
			color: #1d1d1f;
			text-decoration: none;
			border-radius: 980px;
			font-size: 15px;
			text-align: center;
			transition: background 0.2s;
			border: none;
			cursor: pointer;
			margin-bottom: 12px;
		}
		.btn:hover {
			background: #e8e8ed;
		}
		.btn-primary {
			background: #007aff;
			color: white;
		}
		.btn-primary:hover {
			background: #0066d6;
		}
		.authkey-result {
			display: none;
			background: #f5f5f7;
			border-radius: 12px;
			padding: 16px;
			margin-bottom: 24px;
			word-break: break-all;
		}
		.authkey-result.show {
			display: block;
		}
		.authkey-label {
			color: #86868b;
			font-size: 12px;
			margin-bottom: 8px;
		}
		.authkey-value {
			font-family: monospace;
			font-size: 13px;
			background: white;
			padding: 12px;
			border-radius: 8px;
			margin-bottom: 8px;
		}
		.authkey-expires {
			color: #86868b;
			font-size: 12px;
		}
		.copy-btn {
			padding: 8px 16px;
			font-size: 13px;
			margin-top: 8px;
		}
		.loading {
			opacity: 0.6;
			pointer-events: none;
		}
		.error {
			color: #ff3b30;
			font-size: 14px;
			text-align: center;
			margin-bottom: 12px;
			display: none;
		}
		.error.show {
			display: block;
		}
	</style>
</head>
<body>
	<div class="card">
		<div class="avatar">${payload.name.charAt(0).toUpperCase()}</div>
		<h1>${payload.name}</h1>
		<p class="subtitle">欢迎回来</p>
		<div class="info-section">
			<div class="info-item">
				<span class="info-label">用户名</span>
				<span class="info-value">${payload.name}</span>
			</div>
			<div class="info-item">
				<span class="info-label">邮箱</span>
				<span class="info-value">${payload.email}</span>
			</div>
		</div>
		<div class="authkey-result" id="authkeyResult">
			<div class="authkey-label">Tailscale AuthKey</div>
			<div class="authkey-value" id="authkeyValue"></div>
			<div class="authkey-expires" id="authkeyExpires"></div>
			<button class="btn copy-btn" onclick="copyAuthKey()">复制</button>
		</div>
		<p class="error" id="errorMsg"></p>
		<button class="btn btn-primary" id="authkeyBtn" onclick="getAuthKey()">获取 Tailscale AuthKey</button>
		<a href="/auth/logout" class="btn">退出登录</a>
	</div>
	<script>
		async function getAuthKey() {
			const btn = document.getElementById('authkeyBtn');
			const result = document.getElementById('authkeyResult');
			const errorMsg = document.getElementById('errorMsg');
			btn.classList.add('loading');
			btn.textContent = '获取中...';
			errorMsg.classList.remove('show');
			try {
				const res = await fetch('/auth/tailscale-authkey', { method: 'POST' });
				const data = await res.json();
				if (!res.ok) {
					throw new Error(data.error || 'Failed to get authkey');
				}
				document.getElementById('authkeyValue').textContent = data.key;
				document.getElementById('authkeyExpires').textContent = '过期时间: ' + new Date(data.expires).toLocaleString();
				result.classList.add('show');
				btn.textContent = '重新获取 AuthKey';
			} catch (err) {
				errorMsg.textContent = err.message;
				errorMsg.classList.add('show');
				btn.textContent = '获取 Tailscale AuthKey';
			}
			btn.classList.remove('loading');
		}
		function copyAuthKey() {
			const key = document.getElementById('authkeyValue').textContent;
			navigator.clipboard.writeText(key).then(() => {
				const btn = document.querySelector('.copy-btn');
				btn.textContent = '已复制';
				setTimeout(() => btn.textContent = '复制', 2000);
			});
		}
	</script>
</body>
</html>`);
		} catch {
			return c.redirect("/auth/authorize");
		}
	});

	// Generate Tailscale authkey
	user.post("/auth/tailscale-authkey", async (c) => {
		const jwtSecret = c.env.JWT_SECRET;
		const tailscaleApiKey = c.env.TAILSCALE_API_KEY;
		const tailscaleTailnet = c.env.TAILSCALE_TAILNET;
		const token = getCookie(c, "token");

		if (!token) {
			return c.json({ error: "Unauthorized" }, 401);
		}

		let payload: { sub: string };
		try {
			payload = await verify(token, jwtSecret, "HS256") as { sub: string };
		} catch {
			return c.json({ error: "Invalid token" }, 401);
		}

		if (!tailscaleApiKey || !tailscaleTailnet) {
			return c.json({ error: "Tailscale not configured" }, 500);
		}

		const description = `wecom ${payload.sub}`;
		try {
			const authKey = await createTailscaleAuthKey(tailscaleApiKey, tailscaleTailnet, description);
			return c.json({ key: authKey.key, expires: authKey.expires });
		} catch (err) {
			console.error("[Tailscale] Error creating authkey:", err, description);
			return c.json({ error: "Failed to create authkey" }, 500);
		}
	});

	// Logout
	user.get("/auth/logout", (c) => {
		setCookie(c, "token", "", { path: "/", maxAge: 0 });
		return c.redirect("/");
	});

	return user;
}
