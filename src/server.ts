import type { ServerConfig } from "./types";
import { json, isAuthorized, isGeminiAuthorized, resolvePeer, corsHeaders, withCors } from "./http";
import { FORMAT_ROUTES } from "./formats/index";
import { handleFormatEndpoint } from "./routes/format-endpoint";
import { handleGemini } from "./routes/gemini";
import { handleModelsList } from "./routes/models";

export function startServer(config: ServerConfig): { url: string; port: number; hostname: string; close(): Promise<void> } {
	const lastColon = config.bind.lastIndexOf(":");
	const hostname = lastColon > 0 ? config.bind.slice(0, lastColon) : "127.0.0.1";
	const port = lastColon > 0 ? parseInt(config.bind.slice(lastColon + 1), 10) : 4000;
	const tokens = new Set(config.bearerTokens);

	const server = Bun.serve({
		hostname,
		port,
		idleTimeout: 255,
		fetch: async (req): Promise<Response> => {
			const url = new URL(req.url);
			const pathname = url.pathname;
			const peer = resolvePeer(req);

			// CORS preflight — always answered without auth
			if (req.method === "OPTIONS") {
				return new Response(null, { status: 204, headers: corsHeaders() });
			}

			try {
				// Health check — no auth required
				if (req.method === "GET" && pathname === "/healthz") {
					return withCors(json(200, { ok: true, version: config.version }));
				}

				// Gemini routes — separate auth scheme (x-goog-api-key / ?key=)
				if (pathname.startsWith("/v1beta/")) {
					if (!isGeminiAuthorized(req, tokens)) {
						return withCors(json(401, { error: "unauthorized" }));
					}
					return withCors(await handleGemini(config, req, peer));
				}

				// Standard routes — Bearer token auth
				if (!isAuthorized(req, tokens)) {
					return withCors(json(401, { error: "unauthorized" }));
				}

				// Model catalog
				if (req.method === "GET" && pathname === "/v1/models") {
					return withCors(handleModelsList(config));
				}

				// Format routes (OpenAI chat, Anthropic messages, OpenAI responses)
				const format = FORMAT_ROUTES[pathname];
				if (format && req.method === "POST") {
					return withCors(await handleFormatEndpoint(format, config, req, peer));
				}

				return withCors(json(404, { error: `No route: ${req.method} ${pathname}` }));
			} catch (error) {
				return withCors(json(500, { error: "internal error" }));
			}
		},
	});

	const boundHost = server.hostname ?? hostname;
	const boundPort = server.port ?? port;
	return {
		url: `http://${boundHost}:${boundPort}`,
		port: boundPort,
		hostname: boundHost,
		close: async () => {
			server.stop(true);
		},
	};
}
