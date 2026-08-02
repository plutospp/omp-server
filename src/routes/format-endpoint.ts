import type { ServerConfig, ServerFormatModule, ParsedRequest } from "../types";
import { json } from "../http";
import { deriveSessionId, preflightApiKey } from "../request-runtime";
import { runComplete, runStream } from "../run/index";

function mirrorRequestAbort(req: Request): AbortController {
	const controller = new AbortController();
	if (req.signal.aborted) {
		controller.abort(req.signal.reason);
	} else {
		req.signal.addEventListener("abort", () => controller.abort(req.signal.reason), { once: true });
	}
	return controller;
}

export async function handleFormatEndpoint(
	format: ServerFormatModule,
	config: ServerConfig,
	req: Request,
	peer: string,
): Promise<Response> {
	const controller = mirrorRequestAbort(req);

	let body: unknown;
	try {
		body = await req.json();
	} catch (error) {
		return format.formatError(400, "invalid_request_error", `Invalid JSON body: ${String(error)}`);
	}

	const modelId =
		typeof body === "object" && body !== null && typeof (body as { model?: unknown }).model === "string"
			? (body as { model: string }).model
			: undefined;
	if (!modelId) {
		return format.formatError(400, "invalid_request_error", "Missing top-level `model` field");
	}

	const model = config.resolveModel(modelId);
	if (!model) {
		return format.formatError(404, "invalid_request_error", `Unknown model: ${modelId}`);
	}

	let parsed: ParsedRequest;
	try {
		parsed = format.parseRequest(body, req.headers);
	} catch (error) {
		if (controller.signal.aborted) return format.formatError(499, "request_aborted", "client closed request");
		const message = error instanceof Error ? error.message : String(error);
		return format.formatError(400, "invalid_request_error", message);
	}

	if (controller.signal.aborted) return format.formatError(499, "request_aborted", "client closed request");

	// Mirror auth-gateway: honour client-supplied promptCacheKey; otherwise
	// derive a stable per-conversation session id and store it back.
	const sessionId = parsed.options.promptCacheKey ?? deriveSessionId(parsed.modelId, parsed);
	parsed.options.promptCacheKey ??= sessionId;

	let apiKeyResolver;
	try {
		apiKeyResolver = await preflightApiKey(config, model, sessionId, controller.signal);
	} catch (error) {
		if (controller.signal.aborted) return format.formatError(499, "request_aborted", "client closed request");
		const message = error instanceof Error ? error.message : String(error);
		return format.formatError(500, "api_error", message);
	}
	if (apiKeyResolver === undefined) {
		return format.formatError(
			401,
			"authentication_error",
			`No credential available for provider ${model.provider}`,
		);
	}

	if (!parsed.stream) {
		try {
			const msg = await runComplete(model, parsed, config, apiKeyResolver, controller.signal);
			if (msg.stopReason === "aborted" || msg.stopReason === "error") {
				const errorMessage =
					msg.errorMessage ??
					(msg.stopReason === "aborted" ? "Request was aborted" : "Upstream request failed");
				if (msg.stopReason === "aborted") {
					return format.formatError(499, "request_aborted", errorMessage);
				}
				return format.formatError(msg.errorStatus ?? 500, "api_error", errorMessage);
			}
			return json(200, format.encodeResponse(msg, parsed.modelId));
		} catch (error) {
			if (controller.signal.aborted) return format.formatError(499, "request_aborted", "client closed request");
			const message = error instanceof Error ? error.message : String(error);
			return format.formatError(500, "api_error", message);
		}
	}

	let events;
	try {
		events = runStream(model, parsed, config, apiKeyResolver, controller.signal);
	} catch (error) {
		if (controller.signal.aborted) return format.formatError(499, "request_aborted", "client closed request");
		const message = error instanceof Error ? error.message : String(error);
		return format.formatError(500, "api_error", message);
	}

	const sse = format.encodeStream(events, parsed.modelId, parsed.options, {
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
