import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { sign } from "hono/jwt";

const corpId = process.env.WECOM_CORP_ID!;
const agentId = process.env.WECOM_AGENT_ID!;
const corpSecret = process.env.WECOM_CORP_SECRET!;
const jwtSecret = process.env.JWT_SECRET!;

function isWeComClient(userAgent: string | undefined): boolean {
	if (!userAgent) return false;
	return /wxwork/i.test(userAgent);
}

export const auth = new Hono();

// OAuth authorize - redirect to WeCom
auth.get("/authorize", (c) => {
	const state = crypto.randomUUID();
	const url = new URL(c.req.url);
	const callbackUri = `${url.protocol}//${url.host}/auth/callback`;
	const redirectUri = c.req.query("redirect_uri") || "/dashboard";

	// Store state and redirect_uri in cookie
	setCookie(c, "oauth_state", state, {
		httpOnly: true,
		secure: true,
		sameSite: "Lax",
		path: "/auth/",
		maxAge: 600,
	});
	setCookie(c, "oauth_redirect", redirectUri, {
		httpOnly: true,
		secure: true,
		sameSite: "Lax",
		path: "/auth/",
		maxAge: 600,
	});

	const userAgent = c.req.header("user-agent");
	let authorization: URL;

	if (isWeComClient(userAgent)) {
		// 企业微信客户端内：使用 OAuth2 网页授权
		authorization = new URL("https://open.weixin.qq.com/connect/oauth2/authorize");
		authorization.searchParams.set("appid", corpId);
		authorization.searchParams.set("redirect_uri", callbackUri);
		authorization.searchParams.set("response_type", "code");
		authorization.searchParams.set("scope", "snsapi_privateinfo");
		authorization.searchParams.set("state", state);
		authorization.searchParams.set("agentid", agentId);
		authorization.hash = "wechat_redirect";
	} else {
		// 桌面浏览器：使用扫码登录
		authorization = new URL("https://login.work.weixin.qq.com/wwlogin/sso/login");
		authorization.searchParams.set("login_type", "CorpApp");
		authorization.searchParams.set("appid", corpId);
		authorization.searchParams.set("agentid", agentId);
		authorization.searchParams.set("redirect_uri", callbackUri);
		authorization.searchParams.set("state", state);
	}

	return c.redirect(authorization.toString());
});

// OAuth callback - exchange code for user info
auth.get("/callback", async (c) => {
	const code = c.req.query("code");
	const state = c.req.query("state");
	const savedState = getCookie(c, "oauth_state");
	const redirectUri = getCookie(c, "oauth_redirect") || "/dashboard";

	// Clear cookies
	setCookie(c, "oauth_state", "", { path: "/", maxAge: 0 });
	setCookie(c, "oauth_redirect", "", { path: "/", maxAge: 0 });

	if (!code || !state || state !== savedState) {
		return c.redirect("/auth/authorize");
	}

	// Get access token
	const tokenUrl = new URL("https://qyapi.weixin.qq.com/cgi-bin/gettoken");
	tokenUrl.searchParams.set("corpid", corpId);
	tokenUrl.searchParams.set("corpsecret", corpSecret);
	const tokenRes: any = await fetch(tokenUrl.toString()).then((r) => r.json());
	if (tokenRes.errcode !== 0) {
		console.error("Failed to get access token:", tokenRes);
		return c.redirect("/?error=token_failed");
	}

	// Get user info
	const userInfoUrl = new URL("https://qyapi.weixin.qq.com/cgi-bin/auth/getuserinfo");
	userInfoUrl.searchParams.set("access_token", tokenRes.access_token);
	userInfoUrl.searchParams.set("code", code);
	const userRes: any = await fetch(userInfoUrl.toString()).then((r) => r.json());
	if (userRes.errcode !== 0) {
		console.error("Failed to get user info:", userRes);
		return c.redirect("/?error=userinfo_failed");
	}

	// Create JWT token
	const now = Math.floor(Date.now() / 1000);
	const payload = {
		sub: userRes.userid || userRes.open_userid,
		userId: userRes.userid,
		openId: userRes.open_userid,
		deviceId: userRes.device_id,
		iat: now,
		exp: now + 7 * 24 * 60 * 60,
	};
	const token = await sign(payload, jwtSecret);

	// Set session cookie
	setCookie(c, "token", token, {
		httpOnly: true,
		secure: true,
		sameSite: "Lax",
		path: "/",
		maxAge: 7 * 24 * 60 * 60,
	});

	return c.redirect(redirectUri);
});

// Logout
auth.get("/logout", (c) => {
	setCookie(c, "token", "", { path: "/", maxAge: 0 });
	return c.redirect("/");
});
