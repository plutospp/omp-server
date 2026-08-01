/**
 * Gemini `generateContent` wire format module.
 *
 * Handles the Google Generative AI REST surface:
 *   POST /v1beta/models/{model}:generateContent          (non-streaming)
 *   POST /v1beta/models/{model}:streamGenerateContent    (streaming, alt=sse)
 *
 * Auth is via `x-goog-api-key` header or `?key=` query param (NOT Bearer).
 * The model id lives in the URL path; the router resolves it and overrides
 * `parsed.modelId` / `parsed.stream` after calling `parseRequest`.
 */
import { type } from "arktype";
import { ValidationError } from "@oh-my-pi/pi-ai/error";
import type {
	AssistantMessage,
	AssistantMessageEventStream,
	Context,
	ImageContent,
	Message,
	StopReason,
	TextContent,
	Tool,
	TSchema,
} from "@oh-my-pi/pi-ai";
import type {
	AuthGatewayParsedRequestOptions,
	AuthGatewayStreamControl,
} from "@oh-my-pi/pi-ai/auth-gateway/types";
import type {
	FinishReason,
	GenerateContentResponse,
	UsageMetadata,
} from "@oh-my-pi/pi-ai/providers/google-types";
import type { ParsedRequest, ServerFormatModule } from "../types";

// ---------------------------------------------------------------------------
// Arktype schema for the inbound Gemini generateContent body
// ---------------------------------------------------------------------------

const inlineDataSchema = type({
	mimeType: "string",
	data: "string",
});

const partSchema = type({
	"text?": "string",
	"inlineData?": inlineDataSchema,
});

const contentSchema = type({
	"role?": "string",
	parts: partSchema.array(),
});

const generationConfigSchema = type({
	"temperature?": "number",
	"topP?": "number",
	"topK?": "number",
	"maxOutputTokens?": "number",
	"stopSequences?": "string[]",
	"candidateCount?": "number",
});

const functionDeclarationSchema = type({
	name: "string",
	"description?": "string",
	"parameters?": { "[string]": "unknown" },
});

const toolDeclarationSchema = type({
	functionDeclarations: functionDeclarationSchema.array(),
});

const geminiRequestSchema = type({
	"model?": "string",
	"contents?": contentSchema.array(),
	"systemInstruction?": {
		parts: type({ "text?": "string" }).array(),
	},
	"generationConfig?": generationConfigSchema,
	"tools?": toolDeclarationSchema.array(),
	"toolConfig?": { "[string]": "unknown" },
});

// ---------------------------------------------------------------------------
// parseRequest
// ---------------------------------------------------------------------------

function parseRequest(body: unknown, _headers?: Headers): ParsedRequest {
	const parsed = geminiRequestSchema(body);
	if (parsed instanceof type.errors) {
		throw new ValidationError(`gemini: ${parsed.summary}`);
	}
	// biome-ignore lint: arktype instanceof guard doesn't narrow via property-access class ref in tsc
	const data = parsed as typeof geminiRequestSchema.infer;

	const now = Date.now();

	// systemInstruction → context.systemPrompt
	const systemParts: string[] = [];
	if (data.systemInstruction) {
		for (const p of data.systemInstruction.parts) {
			if (p.text) systemParts.push(p.text);
		}
	}

	// contents → context.messages
	const messages: Message[] = [];
	if (data.contents) {
		for (const c of data.contents) {
			const role = c.role === "model" ? "assistant" : "user";
			const parts: (TextContent | ImageContent)[] = [];
			for (const p of c.parts) {
				if (p.text !== undefined) {
					parts.push({ type: "text", text: p.text });
				} else if (p.inlineData) {
					parts.push({
						type: "image",
						data: p.inlineData.data,
						mimeType: p.inlineData.mimeType,
					});
				}
			}
			if (role === "assistant") {
				messages.push({
					role: "assistant",
					content: parts,
					api: "google-generative-ai",
					provider: "google",
					model: data.model ?? "",
					usage: {
						input: 0,
						output: 0,
						cacheRead: 0,
						cacheWrite: 0,
						totalTokens: 0,
						cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
					},
					stopReason: "stop",
					timestamp: now,
				});
			} else {
				messages.push({
					role: "user",
					content: parts,
					timestamp: now,
				});
			}
		}
	}

	// tools → context.tools
	let tools: Tool[] | undefined;
	if (data.tools && data.tools.length > 0) {
		tools = [];
		for (const toolGroup of data.tools) {
			for (const decl of toolGroup.functionDeclarations) {
				tools.push({
					name: decl.name,
					description: decl.description ?? "",
					parameters: (decl.parameters ?? {}) as Record<string, unknown> as TSchema,
				});
			}
		}
		if (tools.length === 0) tools = undefined;
	}

	const context: Context = {
		messages,
		...(systemParts.length > 0 ? { systemPrompt: systemParts } : {}),
		...(tools ? { tools } : {}),
	};

	// generationConfig → options
	const options: AuthGatewayParsedRequestOptions = {};
	const gc = data.generationConfig;
	if (gc) {
		if (gc.maxOutputTokens !== undefined) options.maxOutputTokens = gc.maxOutputTokens;
		if (gc.temperature !== undefined) options.temperature = gc.temperature;
		if (gc.topP !== undefined) options.topP = gc.topP;
		if (gc.topK !== undefined) options.topK = gc.topK;
		if (gc.stopSequences !== undefined) options.stopSequences = gc.stopSequences;
	}

	return {
		modelId: data.model ?? "",
		context,
		stream: false, // Router overrides based on :streamGenerateContent suffix
		options,
	};
}

// ---------------------------------------------------------------------------
// encodeResponse (non-streaming)
// ---------------------------------------------------------------------------

function mapFinishReason(reason: StopReason): FinishReason {
	switch (reason) {
		case "length":
			return "MAX_TOKENS";
		case "stop":
		case "toolUse":
		default:
			return "STOP";
	}
}

function buildUsageMetadata(message: AssistantMessage): UsageMetadata {
	const u = message.usage;
	return {
		promptTokenCount: u.input + u.cacheRead + u.cacheWrite,
		candidatesTokenCount: u.output,
		totalTokenCount: u.totalTokens,
	};
}

function flattenText(message: AssistantMessage): string {
	let text = "";
	for (const part of message.content) {
		if (part.type === "text") text += part.text;
	}
	return text;
}

function encodeResponse(message: AssistantMessage, requestedModelId: string): Record<string, unknown> {
	const text = flattenText(message);
	const response: GenerateContentResponse = {
		candidates: [
			{
				content: {
					role: "model",
					parts: [{ text }],
				},
				finishReason: mapFinishReason(message.stopReason),
				index: 0,
			},
		],
		modelVersion: requestedModelId,
		usageMetadata: buildUsageMetadata(message),
	};
	return response as unknown as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// encodeStream (SSE)
// ---------------------------------------------------------------------------

function encodeStream(
	events: AssistantMessageEventStream,
	requestedModelId: string,
	_options?: AuthGatewayParsedRequestOptions,
	control?: AuthGatewayStreamControl,
): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	let cancelled = control?.signal?.aborted === true;
	const markCancelled = () => {
		cancelled = true;
	};
	control?.signal?.addEventListener("abort", markCancelled, { once: true });

	const writeFrame = (controller: ReadableStreamDefaultController<Uint8Array>, payload: unknown): void => {
		if (!cancelled) controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\r\n\r\n`));
	};

	return new ReadableStream<Uint8Array>({
		async start(controller) {
			try {
				if (cancelled) {
					controller.close();
					return;
				}

				for await (const event of events) {
					if (cancelled) return;
					switch (event.type) {
						case "text_delta": {
							if (event.delta.length > 0) {
								const chunk: GenerateContentResponse = {
									candidates: [
										{
											content: { role: "model", parts: [{ text: event.delta }] },
											index: 0,
										},
									],
									modelVersion: requestedModelId,
								};
								writeFrame(controller, chunk);
							}
							break;
						}

						case "done": {
							const finalChunk: GenerateContentResponse = {
								candidates: [
									{
										content: { role: "model", parts: [] },
										finishReason: mapFinishReason(event.reason),
										index: 0,
									},
								],
								modelVersion: requestedModelId,
								usageMetadata: buildUsageMetadata(event.message),
							};
							writeFrame(controller, finalChunk);
							controller.close();
							return;
						}

						case "error": {
							const errChunk: GenerateContentResponse = {
								error: {
									code: 500,
									message: event.error.errorMessage ?? "stream error",
									status: "INTERNAL",
								},
							};
							writeFrame(controller, errChunk);
							controller.close();
							return;
						}

						default:
							break;
					}
				}

				// Stream ended without terminal `done` (defensive).
				if (!cancelled) {
					const finalChunk: GenerateContentResponse = {
						candidates: [
							{
								content: { role: "model", parts: [] },
								finishReason: "STOP",
								index: 0,
							},
						],
						modelVersion: requestedModelId,
					};
					writeFrame(controller, finalChunk);
					controller.close();
				}
			} catch (err) {
				if (!cancelled) {
					const msg = err instanceof Error ? err.message : String(err);
					const errChunk: GenerateContentResponse = {
						error: { code: 500, message: msg, status: "INTERNAL" },
					};
					writeFrame(controller, errChunk);
					controller.close();
				}
			} finally {
				control?.signal?.removeEventListener("abort", markCancelled);
			}
		},
		cancel(reason) {
			cancelled = true;
			control?.signal?.removeEventListener("abort", markCancelled);
			control?.onCancel?.(reason);
		},
	});
}

// ---------------------------------------------------------------------------
// formatError
// ---------------------------------------------------------------------------

function formatError(status: number, errorType: string, message: string): Response {
	return new Response(
		JSON.stringify({ error: { code: status, message, status: errorType } }),
		{
			status,
			headers: { "Content-Type": "application/json" },
		},
	);
}

// ---------------------------------------------------------------------------
// Module export
// ---------------------------------------------------------------------------

export const geminiFormat: ServerFormatModule = {
	label: "gemini",
	parseRequest,
	encodeResponse,
	encodeStream,
	formatError,
};
