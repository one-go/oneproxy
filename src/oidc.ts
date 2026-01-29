import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { sign, verify } from "hono/jwt";
import type { AppEnv } from "./types";

// WeCom API response types
interface WeComTokenResponse {
	errcode: number;
	errmsg: string;
	access_token?: string;
	expires_in?: number;
}

interface WeComUserInfoResponse {
	errcode: number;
	errmsg: string;
	userid?: string;
	open_userid?: string;
	device_id?: string;
}

// WeCom access token cache
let wecomTokenCache: { token: string; expiresAt: number } | null = null;

async function getWeComAccessToken(corpId: string, corpSecret: string): Promise<string> {
	const now = Date.now();
	// Return cached token if still valid (with 5 min buffer)
	if (wecomTokenCache && wecomTokenCache.expiresAt > now + 5 * 60 * 1000) {
		return wecomTokenCache.token;
	}

	const url = `https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${corpId}&corpsecret=${corpSecret}`;
	console.log("[WeCom] Fetching access token");
	const res = await fetch(url).then((r) => r.json()) as WeComTokenResponse;
	console.log("[WeCom] gettoken response:", { errcode: res.errcode, errmsg: res.errmsg, expires_in: res.expires_in });

	if (res.errcode !== 0 || !res.access_token || !res.expires_in) {
		throw new Error(`WeCom gettoken failed: ${res.errmsg}`);
	}

	wecomTokenCache = {
		token: res.access_token,
		expiresAt: now + res.expires_in * 1000,
	};
	return res.access_token;
}

async function wecomGetUserInfo(accessToken: string, code: string): Promise<WeComUserInfoResponse> {
	const url = `https://qyapi.weixin.qq.com/cgi-bin/auth/getuserinfo?access_token=${accessToken}&code=${code}`;
	console.log("[WeCom] Fetching user info for code:", code.slice(0, 8) + "...");
	const res = await fetch(url).then((r) => r.json()) as WeComUserInfoResponse;
	console.log("[WeCom] getuserinfo response:", res);
	return res;
}

// OIDC RSA key pair for id_token signing
let rsaPrivateKey: CryptoKey | null = null;
let jwk: Record<string, unknown> | null = null;
let kid: string | null = null;

interface RsaJwk {
	kty?: string;
	n?: string;
	e?: string;
	d?: string;
	p?: string;
	q?: string;
	dp?: string;
	dq?: string;
	qi?: string;
	kid?: string;
	use?: string;
	alg?: string;
}

async function initKeys(rsaPrivateKeyJwk?: string) {
	if (rsaPrivateKey) return;

	const isDev = process.env.NODE_ENV !== "production";

	if (rsaPrivateKeyJwk) {
		// Load from environment variable
		const privateJwk: RsaJwk = JSON.parse(rsaPrivateKeyJwk);
		kid = privateJwk.kid || crypto.randomUUID();

		rsaPrivateKey = await crypto.subtle.importKey(
			"jwk",
			privateJwk,
			{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
			true,
			["sign"]
		);

		// Derive public key JWK (remove private components)
		const exportedJwk = await crypto.subtle.exportKey("jwk", rsaPrivateKey);
		jwk = {
			kty: exportedJwk.kty,
			n: exportedJwk.n,
			e: exportedJwk.e,
		};

		console.log("[OIDC] Loaded RSA key from environment (kid:", kid, ")");
	} else if (isDev) {
		// Development: generate new key (with warning)
		console.warn("[OIDC] WARNING: Generating temporary RSA key. Set RSA_PRIVATE_KEY_JWK for production.");

		const keyPair = await crypto.subtle.generateKey(
			{
				name: "RSASSA-PKCS1-v1_5",
				modulusLength: 2048,
				publicExponent: new Uint8Array([1, 0, 1]),
				hash: "SHA-256",
			},
			true,
			["sign", "verify"]
		);

		rsaPrivateKey = keyPair.privateKey;
		const exportedPublicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
		jwk = {
			kty: exportedPublicJwk.kty,
			n: exportedPublicJwk.n,
			e: exportedPublicJwk.e,
		};
		kid = crypto.randomUUID();

		// Print the private key JWK for user to save
		const privateJwk = await crypto.subtle.exportKey("jwk", keyPair.privateKey) as RsaJwk;
		privateJwk.kid = kid;
		privateJwk.use = "sig";
		privateJwk.alg = "RS256";
		console.log("[OIDC] Generated RSA key. To persist, set RSA_PRIVATE_KEY_JWK to:");
		console.log(JSON.stringify(privateJwk));
	} else {
		throw new Error("RSA_PRIVATE_KEY_JWK is required in production");
	}
}

function base64UrlEncode(data: Uint8Array | string): string {
	const str = typeof data === "string" ? data : new TextDecoder().decode(data);
	return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// function base64UrlDecode(str: string): string {
// 	const padded = str + "=".repeat((4 - str.length % 4) % 4);
// 	return atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
// }

async function signRsaJwt(payload: Record<string, unknown>): Promise<string> {
	if (!rsaPrivateKey) {
		throw new Error("RSA key not initialized");
	}

	const header = { alg: "RS256", typ: "JWT", kid };
	const encodedHeader = base64UrlEncode(JSON.stringify(header));
	const encodedPayload = base64UrlEncode(JSON.stringify(payload));
	const signingInput = `${encodedHeader}.${encodedPayload}`;

	const signature = await crypto.subtle.sign(
		"RSASSA-PKCS1-v1_5",
		rsaPrivateKey,
		new TextEncoder().encode(signingInput)
	);

	return `${signingInput}.${base64UrlEncode(String.fromCharCode(...new Uint8Array(signature)))}`;
}

// Encode auth code as JWT (contains user info, no storage needed)
async function encodeAuthCode(jwtSecret: string, data: {
	userId: string;
	email: string;
	name: string;
	clientId: string;
	redirectUri: string;
	nonce?: string;
}): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	const payload = { ...data, iat: now, exp: now + 600 }; // 10 min expiry
	return await sign(payload, jwtSecret);
}

// Decode and verify auth code JWT
async function decodeAuthCode(code: string, jwtSecret: string): Promise<{
	userId: string;
	email: string;
	name: string;
	clientId: string;
	redirectUri: string;
	nonce?: string;
} | null> {
	try {
		const payload = await verify(code, jwtSecret, "HS256");
		return payload as {
			userId: string;
			email: string;
			name: string;
			clientId: string;
			redirectUri: string;
			nonce?: string;
		};
	} catch {
		return null;
	}
}

// Encode access token as JWT
async function encodeAccessToken(jwtSecret: string, data: { sub: string; email: string; name: string }): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	return await sign({ ...data, iat: now, exp: now + 3600 }, jwtSecret); // 1 hour expiry
}

// Decode and verify access token
async function decodeAccessToken(token: string, jwtSecret: string): Promise<{ sub: string; email: string; name: string } | null> {
	try {
		const payload = await verify(token, jwtSecret, "HS256");
		return payload as { sub: string; email: string; name: string };
	} catch {
		return null;
	}
}

function isWeComClient(userAgent: string | undefined): boolean {
	return userAgent ? /wxwork/i.test(userAgent) : false;
}

function isMobileDevice(userAgent: string | undefined): boolean {
	if (!userAgent) return false;
	return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
}

function verifyClient(oidcClientId: string | undefined, oidcClientSecret: string | undefined, clientId: string | undefined, clientSecret: string | undefined): boolean {
	// If OIDC client is not configured, allow all (for internal use only)
	if (!oidcClientId) return true;
	// Verify client credentials
	return clientId === oidcClientId && clientSecret === oidcClientSecret;
}

export function createOidcRoutes() {
	const oidc = new Hono<AppEnv>();

	// WebFinger for domain verification
	oidc.get("/.well-known/webfinger", (c) => {
		const resource = c.req.query("resource");
		if (!resource) return c.json({ error: "Missing resource parameter" }, 400);

		const issuer = c.env.OIDC_ISSUER;
		return c.json({
			subject: resource,
			links: [{ rel: "http://openid.net/specs/connect/1.0/issuer", href: issuer }],
		}, 200, { "Content-Type": "application/jrd+json", "Access-Control-Allow-Origin": "*" });
	});

	// OIDC Discovery
	oidc.get("/.well-known/openid-configuration", (c) => {
		const issuer = c.env.OIDC_ISSUER;
		return c.json({
			issuer,
			authorization_endpoint: `${issuer}/auth/authorize`,
			token_endpoint: `${issuer}/auth/token`,
			userinfo_endpoint: `${issuer}/auth/userinfo`,
			jwks_uri: `${issuer}/.well-known/jwks.json`,
			response_types_supported: ["code"],
			subject_types_supported: ["public"],
			id_token_signing_alg_values_supported: ["RS256"],
			scopes_supported: ["openid", "profile", "email"],
			token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
			claims_supported: ["sub", "email", "name", "preferred_username"],
		});
	});

	// JWKS
	oidc.get("/.well-known/jwks.json", async (c) => {
		await initKeys(c.env.RSA_PRIVATE_KEY_JWK);
		return c.json({ keys: [{ ...jwk, kid, use: "sig", alg: "RS256" }] });
	});

	// OAuth authorize
	oidc.get("/auth/authorize", (c) => {
		const corpId = c.env.WECOM_CORP_ID;
		const agentId = c.env.WECOM_AGENT_ID;

		const state = c.req.query("state") || crypto.randomUUID();
		const url = new URL(c.req.url);
		const callbackUri = `https://${url.host}/auth/callback`;

		const clientId = c.req.query("client_id");
		const redirectUri = c.req.query("redirect_uri") || "/profile";
		const nonce = c.req.query("nonce");

		setCookie(c, "oauth_state", state, { httpOnly: true, secure: true, sameSite: "Lax", path: "/auth/", maxAge: 600 });
		setCookie(c, "oauth_redirect", redirectUri, { httpOnly: true, secure: true, sameSite: "Lax", path: "/auth/", maxAge: 600 });
		if (clientId) setCookie(c, "oauth_client_id", clientId, { httpOnly: true, secure: true, sameSite: "Lax", path: "/auth/", maxAge: 600 });
		if (nonce) setCookie(c, "oauth_nonce", nonce, { httpOnly: true, secure: true, sameSite: "Lax", path: "/auth/", maxAge: 600 });

		let authorization: URL;
		const userAgent = c.req.header("user-agent");

		if (isWeComClient(userAgent)) {
			// 企业微信客户端：使用 OAuth2 静默授权
			authorization = new URL("https://open.weixin.qq.com/connect/oauth2/authorize");
			authorization.searchParams.set("appid", corpId);
			authorization.searchParams.set("redirect_uri", callbackUri);
			authorization.searchParams.set("response_type", "code");
			authorization.searchParams.set("scope", "snsapi_privateinfo");
			authorization.searchParams.set("state", state);
			authorization.searchParams.set("agentid", agentId);
			authorization.hash = "wechat_redirect";
			return c.redirect(authorization.toString());
		}

		if (isMobileDevice(userAgent)) {
			// 手机浏览器：显示提示页面，引导用户在企业微信中打开
			const currentUrl = c.req.url;
			return c.html(`<!DOCTYPE html>
<html>
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>请在企业微信中打开</title>
	<style>
		body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; padding: 40px 20px; text-align: center; background: #f5f5f5; margin: 0; }
		.card { background: white; border-radius: 12px; padding: 30px 20px; max-width: 400px; margin: 0 auto; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
		h1 { font-size: 20px; margin-bottom: 16px; color: #333; }
		p { color: #666; margin-bottom: 20px; line-height: 1.5; }
		.btn { display: block; background: #07c160; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: 500; margin: 10px 0; border: none; font-size: 16px; cursor: pointer; }
		.btn-secondary { background: #f5f5f5; color: #333; }
		.success { color: #07c160; display: none; margin-top: 10px; }
		.steps { text-align: left; background: #f9f9f9; border-radius: 8px; padding: 16px; margin: 20px 0; }
		.steps li { margin: 8px 0; color: #555; }
	</style>
</head>
<body>
	<div class="card">
		<h1>请在企业微信中打开</h1>
		<p>此页面需要在企业微信中打开才能完成登录</p>

		<button class="btn" onclick="copyLink()">复制链接</button>
		<p class="success" id="success">✓ 已复制到剪贴板</p>

		<ol class="steps">
			<li>点击上方按钮复制链接</li>
			<li>打开企业微信</li>
			<li>在任意聊天中粘贴链接并发送</li>
			<li>点击链接完成登录</li>
		</ol>
	</div>
	<script>
		function copyLink() {
			navigator.clipboard.writeText(window.location.href).then(function() {
				document.getElementById('success').style.display = 'block';
				setTimeout(function() {
					document.getElementById('success').style.display = 'none';
				}, 2000);
			});
		}
	</script>
</body>
</html>`);
		}

		// PC 浏览器：扫码登录
		authorization = new URL("https://login.work.weixin.qq.com/wwlogin/sso/login");
		authorization.searchParams.set("login_type", "CorpApp");
		authorization.searchParams.set("appid", corpId);
		authorization.searchParams.set("agentid", agentId);
		authorization.searchParams.set("redirect_uri", callbackUri);
		authorization.searchParams.set("state", state);

		return c.redirect(authorization.toString());
	});

	// OAuth callback
	oidc.get("/auth/callback", async (c) => {
		const corpId = c.env.WECOM_CORP_ID;
		const corpSecret = c.env.WECOM_CORP_SECRET;
		const jwtSecret = c.env.JWT_SECRET;
		const issuer = c.env.OIDC_ISSUER;

		const code = c.req.query("code");
		const state = c.req.query("state");
		const savedState = getCookie(c, "oauth_state");
		const redirectUri = getCookie(c, "oauth_redirect") || "/profile";
		const clientId = getCookie(c, "oauth_client_id");
		const nonce = getCookie(c, "oauth_nonce");

		setCookie(c, "oauth_state", "", { path: "/auth/", maxAge: 0 });
		setCookie(c, "oauth_redirect", "", { path: "/auth/", maxAge: 0 });
		setCookie(c, "oauth_client_id", "", { path: "/auth/", maxAge: 0 });
		setCookie(c, "oauth_nonce", "", { path: "/auth/", maxAge: 0 });

		if (!code || !state || state !== savedState) return c.redirect("/auth/authorize");

		try {
			// Get WeCom access token (cached)
			const accessToken = await getWeComAccessToken(corpId, corpSecret);

			// Get user info
			const userRes = await wecomGetUserInfo(accessToken, code);
			if (userRes.errcode !== 0) {
				console.error("[WeCom] Failed to get user info:", userRes);
				return c.redirect("/?error=userinfo_failed");
			}

			const userId = userRes.userid || userRes.open_userid;
			if (!userId) {
				console.error("[WeCom] No user ID in response:", userRes);
				return c.redirect("/?error=no_userid");
			}
			const userName = userId;
			let userEmail = userId + "@netcat.ai";
			if (userId == "fish") {
					userEmail = "jinliyi@netcat.ai";
			}

			// OIDC flow: return auth code
			if ((redirectUri.startsWith("http://") || redirectUri.startsWith("https://")) && clientId) {
				const authCode = await encodeAuthCode(jwtSecret, { userId, email: userEmail, name: userName, clientId, redirectUri, nonce });
				const redirectUrl = new URL(redirectUri);
				redirectUrl.searchParams.set("code", authCode);
				redirectUrl.searchParams.set("state", state);
				console.log("[OIDC] Redirecting to:", redirectUrl.origin + redirectUrl.pathname);
				return c.redirect(redirectUrl.toString());
			}

			// Internal flow: set session cookie
			const now = Math.floor(Date.now() / 1000);
			const token = await sign({
				sub: issuer, email: userEmail, name: userId,
				iat: now, exp: now + 7 * 24 * 60 * 60,
			}, jwtSecret);
			setCookie(c, "token", token, { httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: 7 * 24 * 60 * 60 });

			return c.redirect(redirectUri);
		} catch (err) {
			console.error("[WeCom] Error in callback:", err);
			return c.redirect("/?error=wecom_error");
		}
	});

	// OIDC Token endpoint
	oidc.post("/auth/token", async (c) => {
		const jwtSecret = c.env.JWT_SECRET;
		const oidcClientId = c.env.OIDC_CLIENT_ID;
		const oidcClientSecret = c.env.OIDC_CLIENT_SECRET;

		const issuer = c.env.OIDC_ISSUER;

		const contentType = c.req.header("content-type") || "";
		const body = contentType.includes("application/json")
			? await c.req.json()
			: await c.req.parseBody() as Record<string, string>;

		const { grant_type, code, redirect_uri, client_id, client_secret } = body;

		// Extract client credentials from Authorization header or body
		let authClientId = client_id;
		let authClientSecret = client_secret;
		const authHeader = c.req.header("authorization");
		if (authHeader?.startsWith("Basic ")) {
			const [id, secret] = atob(authHeader.slice(6)).split(":");
			authClientId = authClientId || id;
			authClientSecret = authClientSecret || secret;
		}

		// Verify client credentials
		if (!verifyClient(oidcClientId, oidcClientSecret, authClientId, authClientSecret)) {
			return c.json({ error: "invalid_client", error_description: "Invalid client credentials" }, 401);
		}

		if (grant_type !== "authorization_code") return c.json({ error: "unsupported_grant_type" }, 400);
		if (!code) return c.json({ error: "invalid_request", error_description: "Missing code" }, 400);

		const authData = await decodeAuthCode(code, jwtSecret);
		if (!authData) return c.json({ error: "invalid_grant", error_description: "Invalid or expired code" }, 400);
		if (authClientId && authData.clientId !== authClientId) return c.json({ error: "invalid_grant", error_description: "Client ID mismatch" }, 400);
		if (redirect_uri && authData.redirectUri !== redirect_uri) return c.json({ error: "invalid_grant", error_description: "Redirect URI mismatch" }, 400);

		const now = Math.floor(Date.now() / 1000);
		const accessToken = await encodeAccessToken(jwtSecret, { sub: authData.userId, email: authData.email, name: authData.name });

		const idTokenPayload: Record<string, unknown> = {
			iss: issuer, sub: authData.userId, aud: authData.clientId,
			exp: now + 3600, iat: now,
			email: authData.email, name: authData.name, preferred_username: authData.userId,
		};
		if (authData.nonce) idTokenPayload.nonce = authData.nonce;

		return c.json({
			access_token: accessToken,
			token_type: "Bearer",
			expires_in: 3600,
			id_token: await signRsaJwt(idTokenPayload),
		});
	});

	// OIDC UserInfo endpoint
	oidc.get("/auth/userinfo", async (c) => {
		const jwtSecret = c.env.JWT_SECRET;
		const authHeader = c.req.header("authorization");
		if (!authHeader?.startsWith("Bearer ")) return c.json({ error: "invalid_token" }, 401);

		const userInfo = await decodeAccessToken(authHeader.slice(7), jwtSecret);
		if (!userInfo) return c.json({ error: "invalid_token" }, 401);

		return c.json({ sub: userInfo.sub, email: userInfo.email, name: userInfo.name, preferred_username: userInfo.sub });
	});

	// User profile page
	oidc.get("/profile", async (c) => {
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
		.logout-btn {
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
		}
		.logout-btn:hover {
			background: #e8e8ed;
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
		<a href="/auth/logout" class="logout-btn">退出登录</a>
	</div>
</body>
</html>`);
		} catch {
			return c.redirect("/auth/authorize");
		}
	});

	// Logout
	oidc.get("/auth/logout", (c) => {
		setCookie(c, "token", "", { path: "/", maxAge: 0 });
		return c.redirect("/");
	});

	return oidc;
}

export { initKeys };
