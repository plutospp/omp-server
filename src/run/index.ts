export { runPassthroughComplete, runPassthroughStream } from "./passthrough";
export { runAgentComplete, runAgentStream, sumUsage } from "./agent";

import type { Api, AssistantMessage, AssistantMessageEventStream, Model } from "@oh-my-pi/pi-ai";
import type { ParsedRequest, ServerConfig } from "../types";
import { runPassthroughComplete, runPassthroughStream } from "./passthrough";
import { runAgentComplete, runAgentStream } from "./agent";

/**
 * Dispatcher: route to passthrough or agent mode based on whether the
 * inbound request carries tools. Tools present → client owns the loop
 * (passthrough); tools absent → server runs the agent loop.
 */
export function runComplete(
	model: Model<Api>,
	parsed: ParsedRequest,
	config: ServerConfig,
	apiKey: string | undefined,
	signal: AbortSignal,
): Promise<AssistantMessage> {
	if (parsed.context.tools?.length) {
		return runPassthroughComplete(model, parsed, apiKey, signal);
	}
	return runAgentComplete(model, parsed, config, apiKey, signal);
}

/**
 * Dispatcher: streaming variant of {@link runComplete}.
 */
export function runStream(
	model: Model<Api>,
	parsed: ParsedRequest,
	config: ServerConfig,
	apiKey: string | undefined,
	signal: AbortSignal,
): AssistantMessageEventStream {
	if (parsed.context.tools?.length) {
		return runPassthroughStream(model, parsed, apiKey, signal);
	}
	return runAgentStream(model, parsed, config, apiKey, signal);
}
