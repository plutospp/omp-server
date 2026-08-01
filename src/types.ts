import type { AuthGatewayParsedRequest, AuthGatewayParsedRequestOptions, AuthGatewayStreamControl } from "@oh-my-pi/pi-ai/auth-gateway/types";
import type { AssistantMessage, AssistantMessageEventStream, Model, Api, Usage } from "@oh-my-pi/pi-ai";
import type { AgentTool } from "@oh-my-pi/pi-agent-core";

export type ParsedRequest = AuthGatewayParsedRequest;

export interface ServerFormatModule {
	label: string;
	parseRequest(body: unknown, headers?: Headers): ParsedRequest;
	encodeResponse(message: AssistantMessage, requestedModelId: string): Record<string, unknown>;
	encodeStream(events: AssistantMessageEventStream, requestedModelId: string, options?: AuthGatewayParsedRequestOptions, control?: AuthGatewayStreamControl): ReadableStream<Uint8Array>;
	formatError(status: number, type: string, message: string): Response;
}

export interface ServerConfig {
	bind: string;
	bearerTokens: string[];
	version: string;
	defaultProvider: string;
	defaultModel?: string;
	agentSystemPrompt: string[];
	agentMaxTurns: number;
	agentTools: AgentTool[];
	getApiKey: (provider: string) => string | undefined;
}
