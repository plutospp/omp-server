import type { ServerConfig } from "../types";
import { json } from "../http";
import { deriveSessionId, preflightApiKey } from "../request-runtime";
import { runComplete, runStream } from "../run/index";
import { geminiFormat } from "../formats/index";

function mirrorRequestAbort(req: Request): AbortController {
	const controller = new AbortController();
	if (req.signal.aborted) {
		controller.abort(req.signal.reason);
	} else {
		req.signal.addEventListener("abort", () => controller.abort(req.signal.reason), { once: true });
	}
	return controller;
}

export async function handleGemini(config: ServerConfig, req: Request, peer: string): Promise<Response> {
	const url = new URL(req.url);
	const pathname = url.pathname;

	// GET /v1beta/models → Gemini-format model listing
	if (req.method === "GET" && pathname === "/v1beta/models") {
		const models = config.listModels();
		const data = models.map((m) => ({
			name: `models/${encodeURIComponent(`${m.provider}/${m.id}`)}`,
			displayName: m.name,
			supportedGenerationMethods: ["generateContent", "streamGenerateContent"],
		}));
		return json(200, { models: data });
	}

	// POST /v1beta/models/{model}:generateContent or :streamGenerateContent
	if (req.method !== "POST") {
		return geminiFormat.formatError(404, "not_found", `No route: ${req.method} ${pathname}`);
	}

	// Extract modelId: segment after /v1beta/models/ up to the ':'
	const modelsPrefix = "/v1beta/models/";
	if (!pathname.startsWith(modelsPrefix)) {
		return geminiFormat.formatError(404, "not_found", `No route: ${req.method} ${pathname}`);
	}

	const remainder = pathname.slice(modelsPrefix.length);
	const colonIdx = remainder.indexOf(":");
	if (colonIdx === -1) {
		return geminiFormat.formatError(400, "invalid_request_error", "Missing method suffix (expected :generateContent or :streamGenerateContent)");
	}

	const modelId = decodeURIComponent(remainder.slice(0, colonIdx));
	const methodSuffix = remainder.slice(colonIdx);

	let stream: boolean;
	if (methodSuffix === ":streamGenerateContent") {
		stream = true;
	} else if (methodSuffix === ":generateContent") {
		stream = false;
	} else {
		return geminiFormat.formatError(400, "invalid_request_error", `Unknown method: ${methodSuffix}`);
	}

	if (!modelId) {
		return geminiFormat.formatError(400, "invalid_request_error", "Missing model id in path");
	}

	const model = config.resolveModel(modelId);
	if (!model) {
		return geminiFormat.formatError(404, "not_found", `Unknown model: ${modelId}`);
	}

	let body: unknown;
	try {
		body = await req.json();
	} catch (error) {
		return geminiFormat.formatError(400, "invalid_request_error", `Invalid JSON body: ${String(error)}`);
	}

	let parsed;
	try {
		parsed = geminiFormat.parseRequest(body, req.headers);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return geminiFormat.formatError(400, "invalid_request_error", message);
	}

	// Stream is derived from path, NOT body
	parsed.stream = stream;

	const controller = mirrorRequestAbort(req);

	// Mirror auth-gateway: honour client-supplied promptCacheKey; otherwise
	// derive a stable per-conversation session id and store it back.
	const sessionId = parsed.options.promptCacheKey ?? deriveSessionId(parsed.modelId, parsed);
	parsed.options.promptCacheKey ??= sessionId;

	let apiKeyResolver;
	try {
		apiKeyResolver = await preflightApiKey(config, model, sessionId, controller.signal);
	} catch (error) {
		if (controller.signal.aborted) return geminiFormat.formatError(499, "request_aborted", "client closed request");
		const message = error instanceof Error ? error.message : String(error);
		return geminiFormat.formatError(500, "api_error", message);
	}
	if (apiKeyResolver === undefined) {
		return geminiFormat.formatError(
			401,
			"authentication_error",
			`No credential available for provider ${model.provider}`,
		);
	}

	if (!stream) {
		try {
			const msg = await runComplete(model, parsed, config, apiKeyResolver, controller.signal);
			if (msg.stopReason === "aborted" || msg.stopReason === "error") {
				const errorMessage =
					msg.errorMessage ??
					(msg.stopReason === "aborted" ? "Request was aborted" : "Upstream request failed");
				if (msg.stopReason === "aborted") {
					return geminiFormat.formatError(499, "request_aborted", errorMessage);
				}
				return geminiFormat.formatError(msg.errorStatus ?? 500, "api_error", errorMessage);
			}
			return json(200, geminiFormat.encodeResponse(msg, modelId));
		} catch (error) {
			if (controller.signal.aborted) return geminiFormat.formatError(499, "request_aborted", "client closed request");
			const message = error instanceof Error ? error.message : String(error);
			return geminiFormat.formatError(500, "api_error", message);
		}
	}

	let events;
	try {
		events = runStream(model, parsed, config, apiKeyResolver, controller.signal);
	} catch (error) {
		if (controller.signal.aborted) return geminiFormat.formatError(499, "request_aborted", "client closed request");
		const message = error instanceof Error ? error.message : String(error);
		return geminiFormat.formatError(500, "api_error", message);
	}

	const sse = geminiFormat.encodeStream(events, modelId, parsed.options, {
		signal: controller.signal,
		onCancel: (reason) => {
			if (!controller.signal.aborted) {
				controller.abort(reason instanceof Error ? reason : new Error("client closed request"));
			}
		},
	});

	return new Response(sse, {
		status: 200,
		headers: {
			"Content-Type": "text/event-stream; charset=utf-8",
			"Cache-Control": "no-cache",
			Connection: "keep-alive",
			"X-Accel-Buffering": "no",
		},
	});
}
