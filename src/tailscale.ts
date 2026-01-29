interface TailscaleAuthKeyResponse {
	id: string;
	key: string;
	created: string;
	expires: string;
	capabilities: {
		devices: {
			create: {
				reusable: boolean;
				ephemeral: boolean;
				preauthorized: boolean;
				tags: string[];
			};
		};
	};
}

export async function createTailscaleAuthKey(apiKey: string, tailnet: string, description: string): Promise<TailscaleAuthKeyResponse> {
	const url = `https://api.tailscale.com/api/v2/tailnet/${tailnet}/keys`;
	const res = await fetch(url, {
		method: "POST",
		headers: {
			"Authorization": `Bearer ${apiKey}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			capabilities: {
				devices: {
					create: {
						reusable: true,
						ephemeral: false,
						preauthorized: true,
						tags: [],
					},
				},
			},
			expirySeconds: 86400,
			description,
		}),
	});

	if (!res.ok) {
		const error = await res.text();
		throw new Error(`Tailscale API error: ${res.status} ${error}`);
	}

	return res.json() as Promise<TailscaleAuthKeyResponse>;
}
