/**
 * Format route table — maps inbound URL paths to their wire-format modules.
 *
 * The three built-in formats reuse pi-ai's existing server modules directly;
 * only Gemini is a new implementation (./gemini.ts).
 */
import * as openaiChat from "@oh-my-pi/pi-ai/providers/openai-chat-server";
import * as anthropic from "@oh-my-pi/pi-ai/providers/anthropic-messages-server";
import * as responses from "@oh-my-pi/pi-ai/providers/openai-responses-server";
import type { ServerFormatModule } from "../types";
import { geminiFormat } from "./gemini";

const openaiChatModule: ServerFormatModule = {
	label: "openai-chat",
	parseRequest: openaiChat.parseRequest,
	encodeResponse: openaiChat.encodeResponse,
	encodeStream: openaiChat.encodeStream,
	formatError: openaiChat.formatError,
};

const anthropicModule: ServerFormatModule = {
	label: "anthropic-messages",
	parseRequest: anthropic.parseRequest,
	encodeResponse: anthropic.encodeResponse,
	encodeStream: anthropic.encodeStream,
	formatError: anthropic.formatError,
};

const responsesModule: ServerFormatModule = {
	label: "openai-responses",
	parseRequest: responses.parseRequest,
	encodeResponse: responses.encodeResponse,
	encodeStream: responses.encodeStream,
	formatError: responses.formatError,
};

export const FORMAT_ROUTES: Record<string, ServerFormatModule> = {
	"/v1/chat/completions": openaiChatModule,
	"/v1/messages": anthropicModule,
	"/v1/responses": responsesModule,
};

export { geminiFormat };
