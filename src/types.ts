import type { AuthGatewayParsedRequest, AuthGatewayParsedRequestOptions, AuthGatewayStreamControl } from "@oh-my-pi/pi-ai/auth-gateway/types";
import type { AssistantMessage, AssistantMessageEventStream, Model, Api, ApiKeyResolver, Usage } from "@oh-my-pi/pi-ai";
import type { AgentTool } from "@oh-my-pi/pi-agent-core";

export type ParsedRequest = AuthGatewayParsedRequest;

export interface ServerFormatModule {
	label: string;
	parseRequest(body: unknown, headers?: Headers): ParsedRequest;
	encodeResponse(message: AssistantMessage, requestedModelId: string): Record<string, unknown>;
	encodeStream(events: AssistantMessageEventStream, requestedModelId: string, options?: AuthGatewayParsedRequestOptions, control?: AuthGatewayStreamControl): ReadableStream<Uint8Array>;
	formatError(status: number, type: string, message: string): Response;
}

/**
 * Runtime model/credential hooks backed by OMP's own `ModelRegistry` and
 * `AuthStorage`. Implemented by the bootstrap in `index.ts` from a live
 * `OmpModelCatalog` + `ModelRegistry`; consumed by every route so model
 * resolution and credential resolution always match `omp models`/OMP's
 * own auth precedence exactly.
 */
export interface RuntimeModelConfig {
	/** Resolve a provider-qualified `"<provider>/<model-id>"` selector. No bare-ID fallback. */
	resolveModel(modelId: string): Model<Api> | undefined;
	/** Current catalog snapshot, excluding this server's own `omp-server` provider. */
	listModels(): readonly Model<Api>[];
	/** Session-scoped credential resolver: OAuth refresh, sibling rotation, command-backed keys, etc. */
	getApiKeyResolver(model: Model<Api>, sessionId: string): ApiKeyResolver;
}

export interface ServerConfig extends RuntimeModelConfig {
	bind: string;
	bearerTokens: string[];
	version: string;
	agentSystemPrompt: string[];
	agentMaxTurns: number;
	agentTools: AgentTool[];
}
