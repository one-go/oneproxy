import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { logger } from "hono/logger";
import { createOidcRoutes, initKeys } from "./oidc";
import { createUserRoutes } from "./user";
import { createWebhookRoutes } from "./webhook";
import { loadEnv, type AppEnv } from "./types";

const port = parseInt(process.env.PORT || "3000", 10);
const isDev = process.env.NODE_ENV !== "production";

const app = new Hono<AppEnv>();

// Request logging
app.use("*", logger());

// Global error handler
app.onError((err, c) => {
	console.error("[Error]", err.message);
	return c.json({ error: "Internal Server Error" }, 500);
});

// Mount OIDC routes first (includes .well-known and /auth/*)
app.route("/", createOidcRoutes());

// Mount user routes (profile, logout, tailscale-authkey)
app.route("/", createUserRoutes());

// Mount webhook routes
app.route("/webhook", createWebhookRoutes());

// Debug endpoint (development only)
if (isDev) {
	app.get("/debug-env", (c) => {
		return c.json({
			hasCorpId: !!c.env.WECOM_CORP_ID,
			hasJwtSecret: !!c.env.JWT_SECRET,
		});
	});
}

// Serve static files (after API routes)
app.use("/*", serveStatic({ root: "./public" }));

// Dashboard route
app.get("/dashboard", serveStatic({ path: "./public/dashboard.html" }));

// Load and validate environment variables
const env = loadEnv();

// Initialize OIDC keys on startup
initKeys(env.RSA_PRIVATE_KEY_JWK).then(() => console.log("OIDC keys initialized"));

console.log(`Starting server on port ${port}...`);

export default {
	port,
	fetch: (req: Request) => app.fetch(req, env),
};
