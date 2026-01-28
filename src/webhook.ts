import { Hono } from "hono";
import type { AppEnv } from "./types";

// Verify GitHub webhook signature
async function verifyGitHubSignature(secret: string, payload: string, signature: string | undefined): Promise<boolean> {
	if (!secret || !signature) {
		return false;
	}

	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);

	const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
	const expectedSignature = "sha256=" + Array.from(new Uint8Array(sig))
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");

	return signature === expectedSignature;
}

interface WeComWebhookResponse {
	errcode: number;
	errmsg: string;
}

async function sendWeComMessage(webhookUrl: string, message: object) {
	if (!webhookUrl) {
		console.error("WECOM_WEBHOOK_URL not configured");
		return;
	}
	try {
		const res = await fetch(webhookUrl, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(message),
		});
		const result = await res.json() as WeComWebhookResponse;
		if (result.errcode !== 0) {
			console.error("Failed to send WeCom message:", result);
		}
	} catch (error) {
		console.error("Error sending WeCom message:", error);
	}
}

export function createWebhookRoutes() {
	const webhook = new Hono<AppEnv>();

	// GitHub webhook handler
	webhook.post("/github", async (c) => {
		const webhookUrl = c.env.WECOM_WEBHOOK_URL || "";
		const githubSecret = c.env.GITHUB_WEBHOOK_SECRET || "";

		const signature = c.req.header("x-hub-signature-256");
		const deliveryId = c.req.header("x-github-delivery");
		const event = c.req.header("x-github-event");
		const body = await c.req.text();

		console.log(`[GitHub Webhook] Received event=${event} delivery=${deliveryId}`);

		// Verify signature
		if (!await verifyGitHubSignature(githubSecret, body, signature)) {
			console.log(`[GitHub Webhook] Invalid signature for delivery=${deliveryId}`);
			return c.json({ error: "Invalid signature" }, 401);
		}

		const payload = JSON.parse(body);

		// Handle workflow_run event (GitHub Actions)
		if (event === "workflow_run") {
			const { action, workflow_run, repository } = payload;

			console.log(`[GitHub Webhook] workflow_run action=${action} repo=${repository.full_name} workflow=${workflow_run.name}`);

			if (action === "completed") {
				const status = workflow_run.conclusion;
				const workflowName = workflow_run.name;
				const repoName = repository.full_name;
				const branch = workflow_run.head_branch;
				const runUrl = workflow_run.html_url;
				const actor = workflow_run.actor?.login || "unknown";

				console.log(`[GitHub Webhook] Workflow completed: ${repoName}/${workflowName} status=${status}`);

				if (status === "success" || status === "failure") {
					const emoji = status === "success" ? "✅" : "❌";
					const statusText = status === "success" ? "成功" : "失败";

					await sendWeComMessage(webhookUrl, {
						msgtype: "markdown",
						markdown: {
							content: `${emoji} **GitHub CI ${statusText}**
> 仓库: ${repoName}
> 工作流: ${workflowName}
> 分支: ${branch}
> 触发者: ${actor}
> [查看详情](${runUrl})`,
						},
					});
				}
			}
		}

		// Handle check_suite event
		if (event === "check_suite") {
			const { action, check_suite, repository } = payload;

			console.log(`[GitHub Webhook] check_suite action=${action} repo=${repository.full_name}`);

			if (action === "completed") {
				const status = check_suite.conclusion;
				const repoName = repository.full_name;
				const branch = check_suite.head_branch;

				console.log(`[GitHub Webhook] Check suite completed: ${repoName} status=${status}`);

				if (status === "success" || status === "failure") {
					const emoji = status === "success" ? "✅" : "❌";
					const statusText = status === "success" ? "成功" : "失败";

					await sendWeComMessage(webhookUrl, {
						msgtype: "markdown",
						markdown: {
							content: `${emoji} **GitHub Check ${statusText}**
> 仓库: ${repoName}
> 分支: ${branch}`,
						},
					});
				}
			}
		}

		return c.json({ ok: true });
	});

	return webhook;
}
