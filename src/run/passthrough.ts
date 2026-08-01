import { completeSimple, streamSimple } from "@oh-my-pi/pi-ai";
import type {
	Api,
	AssistantMessage,
	AssistantMessageEventStream,
	Model,
	SimpleStreamOptions,
} from "@oh-my-pi/pi-ai";
import type { ParsedRequest } from "../types";

/**
 * Map AuthGatewayParsedRequestOptions → SimpleStreamOptions, mirroring the
 * canonical mapping in pi-ai's auth-gateway/server.ts `buildStreamOptions`.
 * Fields without a SimpleStreamOptions slot (seed, logitBias, user,
 * responseFormat, parallelToolCalls, previousResponseId, extra) are dropped —
 * providers cannot consume them.
 */
function buildStreamOptions(
	parsed: ParsedRequest,
	apiKey: string | undefined,
	signal: AbortSignal,
): SimpleStreamOptions {
	const opts: SimpleStreamOptions = { signal };
	const { options } = parsed;

	if (apiKey !== undefined) opts.apiKey = apiKey;
	if (options.maxOutputTokens !== undefined) opts.maxTokens = options.maxOutputTokens;
	if (options.temperature !== undefined) opts.temperature = options.temperature;
	if (options.topP !== undefined) opts.topP = options.topP;
	if (options.topK !== undefined) opts.topK = options.topK;
	if (options.minP !== undefined) opts.minP = options.minP;
	if (options.stopSequences !== undefined) opts.stopSequences = options.stopSequences;
	if (options.presencePenalty !== undefined) opts.presencePenalty = options.presencePenalty;
	if (options.frequencyPenalty !== undefined) opts.frequencyPenalty = options.frequencyPenalty;
	if (options.repetitionPenalty !== undefined) opts.repetitionPenalty = options.repetitionPenalty;
	if (options.metadata !== undefined) opts.metadata = options.metadata;
	if (options.headers !== undefined) opts.headers = { ...(opts.headers ?? {}), ...options.headers };
	if (options.toolChoice !== undefined) {
		opts.toolChoice =
			typeof options.toolChoice === "object" && "name" in options.toolChoice
				? { type: "tool", name: options.toolChoice.name }
				: options.toolChoice;
	}
	if (options.reasoning !== undefined) opts.reasoning = options.reasoning;
	if (options.disableReasoning !== undefined) opts.disableReasoning = options.disableReasoning;
	if (options.hideThinkingSummary !== undefined) opts.hideThinkingSummary = options.hideThinkingSummary;
	if (options.taskBudget !== undefined) opts.taskBudget = options.taskBudget;
	if (options.serviceTier !== undefined) opts.serviceTier = options.serviceTier;
	if (options.cacheRetention !== undefined) opts.cacheRetention = options.cacheRetention;
	if (options.promptCacheKey !== undefined) {
		opts.promptCacheKey = options.promptCacheKey;
		opts.sessionId = options.promptCacheKey;
	}
	if (options.thinkingBudgets) {
		opts.thinkingBudgets = { ...(opts.thinkingBudgets ?? {}), ...options.thinkingBudgets };
	}
	if (options.explicitThinkingBudgetTokens !== undefined) {
		const effort = (options.reasoning ?? "high") as NonNullable<SimpleStreamOptions["reasoning"]>;
		opts.thinkingBudgets = {
			...(opts.thinkingBudgets ?? {}),
			[effort]: options.explicitThinkingBudgetTokens,
		};
		opts.reasoning ??= effort;
	}

	return opts;
}

/**
 * PASSTHROUGH mode: single-shot completion. The client owns the tool loop;
 * we forward the request to the provider and return the raw assistant message.
 */
export async function runPassthroughComplete(
	model: Model<Api>,
	parsed: ParsedRequest,
	apiKey: string | undefined,
	signal: AbortSignal,
): Promise<AssistantMessage> {
	const opts = buildStreamOptions(parsed, apiKey, signal);
	return completeSimple(model, parsed.context, opts);
}

/**
 * PASSTHROUGH mode: streaming completion. Returns the provider event stream
 * directly — the format encoder consumes it.
 */
export function runPassthroughStream(
	model: Model<Api>,
	parsed: ParsedRequest,
	apiKey: string | undefined,
	signal: AbortSignal,
): AssistantMessageEventStream {
	const opts = buildStreamOptions(parsed, apiKey, signal);
	return streamSimple(model, parsed.context, opts);
}
