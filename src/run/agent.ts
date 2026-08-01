import type {
	Api,
	AssistantMessage,
	AssistantMessageEvent,
	AssistantMessageEventStream,
	Message,
	Model,
	Usage,
} from "@oh-my-pi/pi-ai";
import { createAssistantMessageEventStream } from "@oh-my-pi/pi-ai/utils/event-stream";
import { agentLoop } from "@oh-my-pi/pi-agent-core";
import type { AgentContext, AgentEvent, AgentLoopConfig, AgentMessage } from "@oh-my-pi/pi-agent-core";
import type { ParsedRequest, ServerConfig } from "../types";

// ─── Usage summation ───────────────────────────────────────────────────────────

/**
 * Sum usage across multiple assistant messages (one per agent turn).
 * reasoningTokens is summed only when present on at least one message.
 */
export function sumUsage(messages: AssistantMessage[]): Usage {
	const usage: Usage = {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};

	let hasReasoningTokens = false;
	let reasoningTokensSum = 0;

	for (const msg of messages) {
		const u = msg.usage;
		usage.input += u.input;
		usage.output += u.output;
		usage.cacheRead += u.cacheRead;
		usage.cacheWrite += u.cacheWrite;
		usage.totalTokens += u.totalTokens;
		usage.cost.input += u.cost.input;
		usage.cost.output += u.cost.output;
		usage.cost.cacheRead += u.cost.cacheRead;
		usage.cost.cacheWrite += u.cost.cacheWrite;
		usage.cost.total += u.cost.total;
		if (u.reasoningTokens !== undefined) {
			hasReasoningTokens = true;
			reasoningTokensSum += u.reasoningTokens;
		}
	}

	if (hasReasoningTokens) {
		usage.reasoningTokens = reasoningTokensSum;
	}

	return usage;
}

// ─── Collapsed message builder ─────────────────────────────────────────────────

/**
 * Build a single collapsed AssistantMessage from all assistant turns.
 * Text content is concatenated in order; thinking is concatenated too.
 * Tool calls are NOT included in the returned content.
 */
function buildCollapsedMessage(
	assistantMessages: AssistantMessage[],
	model: Model<Api>,
	stopReason: "stop" | "length" | "error",
): AssistantMessage {
	const textParts: string[] = [];
	const thinkingParts: string[] = [];

	for (const msg of assistantMessages) {
		for (const block of msg.content) {
			if (block.type === "text") {
				textParts.push(block.text);
			} else if (block.type === "thinking") {
				thinkingParts.push(block.thinking);
			}
		}
	}

	const content: AssistantMessage["content"] = [];
	const joinedThinking = thinkingParts.join("\n");
	if (joinedThinking) {
		content.push({ type: "thinking", thinking: joinedThinking });
	}
	content.push({ type: "text", text: textParts.join("\n") });

	return {
		role: "assistant",
		content,
		api: model.api,
		provider: model.provider,
		model: model.id,
		usage: sumUsage(assistantMessages),
		stopReason,
		timestamp: Date.now(),
	};
}

// ─── Internal abort controller ─────────────────────────────────────────────────

/**
 * Create an internal AbortController linked to the external signal.
 * Aborting the internal controller also fires when the external signal aborts.
 * Returns the internal signal (pass to agentLoop) and an abort() trigger.
 */
function linkedAbortController(externalSignal: AbortSignal): {
	signal: AbortSignal;
	abort: () => void;
} {
	const controller = new AbortController();
	if (externalSignal.aborted) {
		controller.abort(externalSignal.reason);
	} else {
		externalSignal.addEventListener("abort", () => controller.abort(externalSignal.reason), { once: true });
	}
	return { signal: controller.signal, abort: () => controller.abort() };
}

// ─── Agent context + loop config builders ──────────────────────────────────────

function buildAgentContext(parsed: ParsedRequest, config: ServerConfig): AgentContext {
	return {
		systemPrompt: config.agentSystemPrompt.length
			? config.agentSystemPrompt
			: (parsed.context.systemPrompt ?? []),
		messages: parsed.context.messages as AgentMessage[],
		tools: config.agentTools,
	};
}

/**
 * Derive prompts (the trailing user message) and the history context.
 * The last user message becomes the prompt; everything before it is history.
 */
function splitPromptAndHistory(parsed: ParsedRequest): {
	prompts: AgentMessage[];
	history: AgentMessage[];
} {
	const messages = parsed.context.messages as AgentMessage[];
	let lastUserIdx = -1;
	for (let i = messages.length - 1; i >= 0; i--) {
		if (messages[i].role === "user") {
			lastUserIdx = i;
			break;
		}
	}
	if (lastUserIdx === -1) {
		return { prompts: [], history: messages };
	}
	return {
		prompts: [messages[lastUserIdx]],
		history: messages.slice(0, lastUserIdx),
	};
}

function buildLoopConfig(
	model: Model<Api>,
	parsed: ParsedRequest,
	apiKey: string | undefined,
	internalSignal: AbortSignal,
): AgentLoopConfig {
	const loopConfig: AgentLoopConfig = {
		model,
		convertToLlm: (messages: AgentMessage[]): Message[] =>
			messages.filter(
				(m): m is Message =>
					m.role === "user" || m.role === "assistant" || m.role === "toolResult",
			),
		getApiKey: () => apiKey,
		signal: internalSignal,
	};

	const { options } = parsed;
	if (options.reasoning !== undefined) loopConfig.reasoning = options.reasoning;
	if (options.serviceTier !== undefined) loopConfig.serviceTier = options.serviceTier;
	if (options.temperature !== undefined) loopConfig.temperature = options.temperature;
	if (options.maxOutputTokens !== undefined) loopConfig.maxTokens = options.maxOutputTokens;
	if (options.topP !== undefined) loopConfig.topP = options.topP;

	return loopConfig;
}

// ─── Agent complete ────────────────────────────────────────────────────────────

/**
 * AGENT mode: run the full agent loop to completion, consuming tool calls
 * internally, and return ONE collapsed AssistantMessage with summed usage.
 */
export async function runAgentComplete(
	model: Model<Api>,
	parsed: ParsedRequest,
	config: ServerConfig,
	apiKey: string | undefined,
	signal: AbortSignal,
): Promise<AssistantMessage> {
	const { prompts, history } = splitPromptAndHistory(parsed);
	const agentContext = buildAgentContext(parsed, config);
	agentContext.messages = history;

	const { signal: internalSignal, abort } = linkedAbortController(signal);
	const loopConfig = buildLoopConfig(model, parsed, apiKey, internalSignal);

	const stream = agentLoop(prompts, agentContext, loopConfig, internalSignal);

	const assistantMessages: AssistantMessage[] = [];
	let turnCount = 0;
	let finalStopReason: "stop" | "length" | "error" = "stop";

	for await (const event of stream) {
		if (internalSignal.aborted) break;

		switch (event.type) {
			case "turn_start":
				turnCount++;
				if (turnCount > config.agentMaxTurns) {
					abort();
					break;
				}
				break;
			case "message_end":
				if (event.message.role === "assistant") {
					assistantMessages.push(event.message as AssistantMessage);
					const sr = (event.message as AssistantMessage).stopReason;
					if (sr === "length" || sr === "error") {
						finalStopReason = sr;
					}
				}
				break;
		}
	}

	if (assistantMessages.length === 0) {
		return {
			role: "assistant",
			content: [{ type: "text", text: "" }],
			api: model.api,
			provider: model.provider,
			model: model.id,
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason: internalSignal.aborted ? "error" : "stop",
			timestamp: Date.now(),
		};
	}

	return buildCollapsedMessage(assistantMessages, model, finalStopReason);
}

// ─── Agent stream ──────────────────────────────────────────────────────────────

/**
 * AGENT mode: stream agent events through an AssistantMessageEventStream.
 * Forwards text_delta/thinking_delta events from each turn, then emits a
 * synthetic done event with the collapsed message at the end.
 */
export function runAgentStream(
	model: Model<Api>,
	parsed: ParsedRequest,
	config: ServerConfig,
	apiKey: string | undefined,
	signal: AbortSignal,
): AssistantMessageEventStream {
	const out = createAssistantMessageEventStream();

	(async () => {
		const { prompts, history } = splitPromptAndHistory(parsed);
		const agentContext = buildAgentContext(parsed, config);
		agentContext.messages = history;

		const { signal: internalSignal, abort } = linkedAbortController(signal);
		const loopConfig = buildLoopConfig(model, parsed, apiKey, internalSignal);

		const agentStream = agentLoop(prompts, agentContext, loopConfig, internalSignal);

		const assistantMessages: AssistantMessage[] = [];
		let turnCount = 0;

		try {
			for await (const event of agentStream) {
				if (internalSignal.aborted) break;

				switch (event.type) {
					case "turn_start":
						turnCount++;
						if (turnCount > config.agentMaxTurns) {
							abort();
							break;
						}
						break;
					case "message_update": {
						const ame = (event as Extract<AgentEvent, { type: "message_update" }>)
							.assistantMessageEvent;
						out.push(ame);
						break;
					}
					case "message_end":
						if (event.message.role === "assistant") {
							assistantMessages.push(event.message as AssistantMessage);
						}
						break;
					case "agent_end": {
						const collapsed = buildCollapsedMessage(assistantMessages, model, "stop");
						out.push({ type: "done", reason: "stop", message: collapsed });
						out.end(collapsed);
						return;
					}
				}
			}

			// Loop ended without agent_end (e.g. abort or max turns)
			if (!out.done) {
				const collapsed = buildCollapsedMessage(assistantMessages, model, "stop");
				out.push({ type: "done", reason: "stop", message: collapsed });
				out.end(collapsed);
			}
		} catch (err) {
			if (out.done) return;
			const errorMessage: AssistantMessage = {
				role: "assistant",
				content: [{ type: "text", text: "" }],
				api: model.api,
				provider: model.provider,
				model: model.id,
				usage: {
					input: 0,
					output: 0,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 0,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
				},
				stopReason: "error",
				errorMessage: err instanceof Error ? err.message : String(err),
				timestamp: Date.now(),
			};
			out.push({ type: "error", reason: "error", error: errorMessage });
			out.fail(err);
		}
	})();

	return out;
}
