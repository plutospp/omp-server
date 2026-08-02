import { deterministicUuid } from "@oh-my-pi/pi-ai/utils/deterministic-id";
import { resolveApiKeyOnce, seedApiKeyResolver } from "@oh-my-pi/pi-ai";
import type { Api, ApiKey, ApiKeyResolver, Model } from "@oh-my-pi/pi-ai";
import type { ParsedRequest, RuntimeModelConfig } from "./types";

/**
 * Derive a stable cache identity from the parts of the request that don't
 * carry per-turn mutation. Mirrors the auth-gateway implementation: model
 * selector, joined system prompt, serialized tools, then the first message's
 * role+content.
 *
 * Does NOT mutate `parsed`. Callers must store the returned value back into
 * `parsed.options.promptCacheKey` only when it was not already set.
 */
export function deriveSessionId(modelId: string, parsed: ParsedRequest): string {
	const existing = parsed.options.promptCacheKey;
	if (existing) return existing;
	const parts: string[] = [modelId];
	const { context } = parsed;
	if (context.systemPrompt && context.systemPrompt.length > 0) {
		parts.push(context.systemPrompt.join("\n\n"));
	}
	if (context.tools && context.tools.length > 0) {
		parts.push(JSON.stringify(context.tools));
	}
	const first = context.messages?.[0];
	if (first) {
		parts.push(JSON.stringify({ role: first.role, content: first.content }));
	}
	const seed = parts.join("\u0000");
	return deterministicUuid(seed);
}

/**
 * Preflight the credential resolver: call it once to mint/refresh the
 * bearer, then wrap the resolver with the resolved seed so per-request
 * OAuth refresh and sibling rotation still work on retries.
 *
 * Any error thrown by `config.getApiKeyResolver(...)` or
 * `resolveApiKeyOnce(...)` is propagated uncaught — the route handler is
 * responsible for catching and mapping it.
 */
export async function preflightApiKey(
	config: RuntimeModelConfig,
	model: Model<Api>,
	sessionId: string,
	signal: AbortSignal,
): Promise<ApiKeyResolver | undefined> {
	const resolver = config.getApiKeyResolver(model, sessionId);
	const key = await resolveApiKeyOnce(resolver, signal);
	if (!key) return undefined;
	return seedApiKeyResolver(key, resolver);
}
