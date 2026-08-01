import { timingSafeEqual } from "node:crypto";

export function json(status: number, body: unknown, headers?: Record<string, string>): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json", ...headers },
	});
}

function constantTimeMatch(a: string, b: string): boolean {
	const bufA = Buffer.from(a);
	const bufB = Buffer.from(b);
	if (bufA.length !== bufB.length) {
		// Length-safe fallback: compare against self to burn constant time, return false.
		timingSafeEqual(bufA, bufA);
		return false;
	}
	return timingSafeEqual(bufA, bufB);
}

function matchesAnyToken(value: string, tokens: ReadonlySet<string>): boolean {
	for (const token of tokens) {
		if (constantTimeMatch(value, token)) return true;
	}
	return false;
}

export function isAuthorized(req: Request, tokens: ReadonlySet<string>): boolean {
	if (tokens.size === 0) return true;
	// Bearer token (OpenAI SDK, generic clients)
	const auth = req.headers.get("authorization");
	if (auth) {
		const match = /^Bearer\s+(.+)$/i.exec(auth);
		if (match && matchesAnyToken(match[1], tokens)) return true;
	}
	// x-api-key header (Anthropic SDK)
	const xApiKey = req.headers.get("x-api-key");
	if (xApiKey && matchesAnyToken(xApiKey, tokens)) return true;
	return false;
}

export function isGeminiAuthorized(req: Request, tokens: ReadonlySet<string>): boolean {
	if (tokens.size === 0) return true;
	const headerKey = req.headers.get("x-goog-api-key");
	if (headerKey && matchesAnyToken(headerKey, tokens)) return true;
	const url = new URL(req.url);
	const queryKey = url.searchParams.get("key");
	if (queryKey && matchesAnyToken(queryKey, tokens)) return true;
	return false;
}

export function resolvePeer(req: Request): string {
	const forwarded = req.headers.get("x-forwarded-for");
	if (forwarded) return forwarded.split(",")[0].trim();
	const realIp = req.headers.get("x-real-ip");
	if (realIp) return realIp.trim();
	// Bun.serve exposes remoteAddress on the server request info; best-effort
	// fallback when the property is absent (e.g. non-Bun runtimes).
	return (req as unknown as { remoteAddress?: string }).remoteAddress ?? "unknown";
}

export function corsHeaders(): Record<string, string> {
	return {
		"Access-Control-Allow-Origin": "*",
		"Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key, x-goog-api-key",
		"Access-Control-Max-Age": "86400",
	};
}

export function withCors(response: Response): Response {
	const headers = new Headers(response.headers);
	for (const [k, v] of Object.entries(corsHeaders())) {
		headers.set(k, v);
	}
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
