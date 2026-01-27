import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { sign } from "hono/jwt";

const corpId = process.env.WECOM_CORP_ID!;
const agentId = process.env.WECOM_AGENT_ID!;
const corpSecret = process.env.WECOM_CORP_SECRET!;
const jwtSecret = process.env.JWT_SECRET!;

// OIDC client credentials (for third-party like Tailscale)
const oidcClientId = process.env.OIDC_CLIENT_ID;
const oidcClientSecret = process.env.OIDC_CLIENT_SECRET;

function verifyClient(clientId: string | undefined, clientSecret: string | undefined): boolean {
	// If OIDC client is not configured, allow all (for internal use only)
	if (!oidcClientId) return true;
	// Verify client credentials
	return clientId === oidcClientId && clientSecret === oidcClientSecret;
}

// WeCom access token cache
let wecomTokenCache: { token: string; expiresAt: number } | null = null;

async function getWeComAccessToken(): Promise<string> {
	const now = Date.now();
	// Return cached token if still valid (with 5 min buffer)
	if (wecomTokenCache && wecomTokenCache.expiresAt > now + 5 * 60 * 1000) {
		return wecomTokenCache.token;
	}

	const url = `https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${corpId}&corpsecret=${corpSecret}`;
	console.log("[WeCom] Fetching access token");
	const res: any = await fetch(url).then((r) => r.json());
	console.log("[WeCom] gettoken response:", { errcode: res.errcode, errmsg: res.errmsg, expires_in: res.expires_in });

	if (res.errcode !== 0) {
		throw new Error(`WeCom gettoken failed: ${res.errmsg}`);
	}

	wecomTokenCache = {
		token: res.access_token,
		expiresAt: now + res.expires_in * 1000,
	};
	return res.access_token;
}

async function wecomGetUserInfo(accessToken: string, code: string): Promise<any> {
	const url = `https://qyapi.weixin.qq.com/cgi-bin/auth/getuserinfo?access_token=${accessToken}&code=${code}`;
	console.log("[WeCom] Fetching user info for code:", code.slice(0, 8) + "...");
	const res = await fetch(url).then((r) => r.json());
	console.log("[WeCom] getuserinfo response:", res);
	return res;
}

async function wecomGetUserDetail(accessToken: string, userid: string): Promise<any> {
	const url = `https://qyapi.weixin.qq.com/cgi-bin/user/get?access_token=${accessToken}&userid=${userid}`;
	console.log("[WeCom] Fetching user detail for:", userid);
	const res = await fetch(url).then((r) => r.json());
	console.log("[WeCom] user/get response:", res);
	return res;
}

// OIDC RSA key pair for id_token signing
let rsaKeyPair: CryptoKeyPair | null = null;
let jwk: Record<string, unknown> | null = null;
let kid: string | null = null;

async function initKeys() {
	if (rsaKeyPair) return;

	rsaKeyPair = await crypto.subtle.generateKey(
		{
			name: "RSASSA-PKCS1-v1_5",
			modulusLength: 2048,
			publicExponent: new Uint8Array([1, 0, 1]),
			hash: "SHA-256",
		},
		true,
		["sign", "verify"]
	);

	jwk = await crypto.subtle.exportKey("jwk", rsaKeyPair.publicKey) as Record<string, unknown>;
	kid = crypto.randomUUID();
}

function base64UrlEncode(data: Uint8Array | string): string {
	const str = typeof data === "string" ? data : new TextDecoder().decode(data);
	return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(str: string): string {
	const padded = str + "=".repeat((4 - str.length % 4) % 4);
	return atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
}

async function signRsaJwt(payload: Record<string, unknown>): Promise<string> {
	await initKeys();

	const header = { alg: "RS256", typ: "JWT", kid };
	const encodedHeader = base64UrlEncode(JSON.stringify(header));
	const encodedPayload = base64UrlEncode(JSON.stringify(payload));
	const signingInput = `${encodedHeader}.${encodedPayload}`;

	const signature = await crypto.subtle.sign(
		"RSASSA-PKCS1-v1_5",
		rsaKeyPair!.privateKey,
		new TextEncoder().encode(signingInput)
	);

	return `${signingInput}.${base64UrlEncode(String.fromCharCode(...new Uint8Array(signature)))}`;
}

// Encode auth code as JWT (contains user info, no storage needed)
async function encodeAuthCode(data: {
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

// Decode auth code JWT
function decodeAuthCode(code: string): {
	userId: string;
	email: string;
	name: string;
	clientId: string;
	redirectUri: string;
	nonce?: string;
} | null {
	try {
		const [, payloadB64] = code.split(".");
		const payload = JSON.parse(base64UrlDecode(payloadB64));
		if (payload.exp < Math.floor(Date.now() / 1000)) return null;
		return payload;
	} catch {
		return null;
	}
}

// Encode access token as JWT
async function encodeAccessToken(data: { sub: string; email: string; name: string }): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	return await sign({ ...data, iat: now, exp: now + 3600 }, jwtSecret); // 1 hour expiry
}

// Decode access token
function decodeAccessToken(token: string): { sub: string; email: string; name: string } | null {
	try {
		const [, payloadB64] = token.split(".");
		const payload = JSON.parse(base64UrlDecode(payloadB64));
		if (payload.exp < Math.floor(Date.now() / 1000)) return null;
		return payload;
	} catch {
		return null;
	}
}

function isWeComClient(userAgent: string | undefined): boolean {
	return userAgent ? /wxwork/i.test(userAgent) : false;
}

export const oidc = new Hono();

// WebFinger for domain verification
oidc.get("/.well-known/webfinger", (c) => {
	const resource = c.req.query("resource");
	if (!resource) return c.json({ error: "Missing resource parameter" }, 400);

	const issuer = `https://${new URL(c.req.url).host}`;
	return c.json({
		subject: resource,
		links: [{ rel: "http://openid.net/specs/connect/1.0/issuer", href: issuer }],
	}, 200, { "Content-Type": "application/jrd+json", "Access-Control-Allow-Origin": "*" });
});

// OIDC Discovery
oidc.get("/.well-known/openid-configuration", (c) => {
	const issuer = `https://${new URL(c.req.url).host}`;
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
	await initKeys();
	return c.json({ keys: [{ ...jwk, kid, use: "sig", alg: "RS256" }] });
});

// OAuth authorize
oidc.get("/auth/authorize", (c) => {
	const state = c.req.query("state") || crypto.randomUUID();
	const url = new URL(c.req.url);
	const callbackUri = `https://${url.host}/auth/callback`;

	const clientId = c.req.query("client_id");
	const redirectUri = c.req.query("redirect_uri") || "/dashboard";
	const nonce = c.req.query("nonce");

	setCookie(c, "oauth_state", state, { httpOnly: true, secure: true, sameSite: "Lax", path: "/auth/", maxAge: 600 });
	setCookie(c, "oauth_redirect", redirectUri, { httpOnly: true, secure: true, sameSite: "Lax", path: "/auth/", maxAge: 600 });
	if (clientId) setCookie(c, "oauth_client_id", clientId, { httpOnly: true, secure: true, sameSite: "Lax", path: "/auth/", maxAge: 600 });
	if (nonce) setCookie(c, "oauth_nonce", nonce, { httpOnly: true, secure: true, sameSite: "Lax", path: "/auth/", maxAge: 600 });

	let authorization: URL;
	if (isWeComClient(c.req.header("user-agent"))) {
		authorization = new URL("https://open.weixin.qq.com/connect/oauth2/authorize");
		authorization.searchParams.set("appid", corpId);
		authorization.searchParams.set("redirect_uri", callbackUri);
		authorization.searchParams.set("response_type", "code");
		authorization.searchParams.set("scope", "snsapi_privateinfo");
		authorization.searchParams.set("state", state);
		authorization.searchParams.set("agentid", agentId);
		authorization.hash = "wechat_redirect";
	} else {
		authorization = new URL("https://login.work.weixin.qq.com/wwlogin/sso/login");
		authorization.searchParams.set("login_type", "CorpApp");
		authorization.searchParams.set("appid", corpId);
		authorization.searchParams.set("agentid", agentId);
		authorization.searchParams.set("redirect_uri", callbackUri);
		authorization.searchParams.set("state", state);
	}

	return c.redirect(authorization.toString());
});

// OAuth callback
oidc.get("/auth/callback", async (c) => {
	const code = c.req.query("code");
	const state = c.req.query("state");
	const savedState = getCookie(c, "oauth_state");
	const redirectUri = getCookie(c, "oauth_redirect") || "/dashboard";
	const clientId = getCookie(c, "oauth_client_id");
	const nonce = getCookie(c, "oauth_nonce");

	setCookie(c, "oauth_state", "", { path: "/auth/", maxAge: 0 });
	setCookie(c, "oauth_redirect", "", { path: "/auth/", maxAge: 0 });
	setCookie(c, "oauth_client_id", "", { path: "/auth/", maxAge: 0 });
	setCookie(c, "oauth_nonce", "", { path: "/auth/", maxAge: 0 });

	if (!code || !state || state !== savedState) return c.redirect("/auth/authorize");

	try {
		// Get WeCom access token (cached)
		const accessToken = await getWeComAccessToken();

		// Get user info
		const userRes: any = await wecomGetUserInfo(accessToken, code);
		if (userRes.errcode !== 0) {
			console.error("[WeCom] Failed to get user info:", userRes);
			return c.redirect("/?error=userinfo_failed");
		}

		// Get detailed user info
		// let userName = "", userEmail = "";
		// if (userRes.userid) {
		// 	const detailRes: any = await wecomGetUserDetail(accessToken, userRes.userid);
		// 	if (detailRes.errcode === 0) {
		// 		userName = detailRes.name || "";
		// 		userEmail = detailRes.email || detailRes.biz_mail || "";
		// 	}
		// }

		const userId = userRes.userid || userRes.open_userid;
		const userName = userId;
		let userEmail = userId + "@netcat.ai";
		if (userId == 'fish') {
		    userEmail = 'jinliyi@netcat.ai'
		}

		// OIDC flow: return auth code
		if ((redirectUri.startsWith("http://") || redirectUri.startsWith("https://")) && clientId) {
			const authCode = await encodeAuthCode({ userId, email: userEmail, name: userName, clientId, redirectUri, nonce });
			const redirectUrl = new URL(redirectUri);
			redirectUrl.searchParams.set("code", authCode);
			redirectUrl.searchParams.set("state", state);
			console.log("[OIDC] Redirecting to:", redirectUrl.origin + redirectUrl.pathname);
			return c.redirect(redirectUrl.toString());
		}

		// Internal flow: set session cookie
		const now = Math.floor(Date.now() / 1000);
		const token = await sign({
			sub: userId, userId: userRes.userid, openId: userRes.open_userid, deviceId: userRes.device_id,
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
	const issuer = `https://${new URL(c.req.url).host}`;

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
	if (!verifyClient(authClientId, authClientSecret)) {
		return c.json({ error: "invalid_client", error_description: "Invalid client credentials" }, 401);
	}

	if (grant_type !== "authorization_code") return c.json({ error: "unsupported_grant_type" }, 400);
	if (!code) return c.json({ error: "invalid_request", error_description: "Missing code" }, 400);

	const authData = decodeAuthCode(code);
	if (!authData) return c.json({ error: "invalid_grant", error_description: "Invalid or expired code" }, 400);
	if (authClientId && authData.clientId !== authClientId) return c.json({ error: "invalid_grant", error_description: "Client ID mismatch" }, 400);
	if (redirect_uri && authData.redirectUri !== redirect_uri) return c.json({ error: "invalid_grant", error_description: "Redirect URI mismatch" }, 400);

	const now = Math.floor(Date.now() / 1000);
	const accessToken = await encodeAccessToken({ sub: authData.userId, email: authData.email, name: authData.name });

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
oidc.get("/auth/userinfo", (c) => {
	const authHeader = c.req.header("authorization");
	if (!authHeader?.startsWith("Bearer ")) return c.json({ error: "invalid_token" }, 401);

	const userInfo = decodeAccessToken(authHeader.slice(7));
	if (!userInfo) return c.json({ error: "invalid_token" }, 401);

	return c.json({ sub: userInfo.sub, email: userInfo.email, name: userInfo.name, preferred_username: userInfo.sub });
});

// Logout
oidc.get("/auth/logout", (c) => {
	setCookie(c, "token", "", { path: "/", maxAge: 0 });
	return c.redirect("/");
});

export { initKeys };
