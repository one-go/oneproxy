import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { createOidcRoutes, initKeys } from "./oidc";
import { createWebhookRoutes } from "./webhook";
import type { Bindings } from "./types";

const port = parseInt(process.env.PORT || "3000", 10);

const app = new Hono<{ Bindings: Bindings }>();

// Serve static files
app.use("/*", serveStatic({ root: "./public" }));

// Dashboard route (serve dashboard.html)
app.get("/dashboard", serveStatic({ path: "./public/dashboard.html" }));

// Mount OIDC routes (includes .well-known and /auth/*)
app.route("/", createOidcRoutes());

// Mount webhook routes
app.route("/webhook", createWebhookRoutes());

// Initialize OIDC keys on startup
initKeys().then(() => console.log("OIDC keys initialized"));

console.log(`Starting server on port ${port}...`);
export default { port, fetch: app.fetch };
