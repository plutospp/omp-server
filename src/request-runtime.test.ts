import { describe, expect, it } from "bun:test";
import type { Message, Tool } from "@oh-my-pi/pi-ai";
import { deriveSessionId } from "./request-runtime";
import type { ParsedRequest } from "./types";

function userMessage(content: string): Message {
	return { role: "user", content, timestamp: 0 };
}

function fakeTool(name: string): Tool {
	return { name, description: "test tool", parameters: {} as Tool["parameters"] };
}

function makeParsed(overrides: Partial<ParsedRequest> & { modelId: string }): ParsedRequest {
	return {
		context: {
			messages: [userMessage("Hello")],
		},
		stream: false,
		options: {},
		...overrides,
	} as ParsedRequest;
}

describe("deriveSessionId", () => {
	it("returns existing promptCacheKey unchanged when already set", () => {
		const existingKey = "client-supplied-key-abc";
		const parsed = makeParsed({
			modelId: "test/model",
			options: { promptCacheKey: existingKey },
		});
		const result = deriveSessionId(parsed.modelId, parsed);
		expect(result).toBe(existingKey);
	});

	it("is deterministic: two identical calls produce the same session id", () => {
		const parsed1 = makeParsed({ modelId: "deepseek/deepseek-v4-flash" });
		const parsed2 = makeParsed({ modelId: "deepseek/deepseek-v4-flash" });
		const id1 = deriveSessionId(parsed1.modelId, parsed1);
		const id2 = deriveSessionId(parsed2.modelId, parsed2);
		expect(id1).toBe(id2);
		expect(typeof id1).toBe("string");
		expect(id1.length).toBeGreaterThan(0);
	});

	it("changes when only the first message content differs", () => {
		const parsedA = makeParsed({
			modelId: "test/model",
			context: { messages: [userMessage("content-a")] },
		});
		const parsedB = makeParsed({
			modelId: "test/model",
			context: { messages: [userMessage("content-b")] },
		});
		const idA = deriveSessionId(parsedA.modelId, parsedA);
		const idB = deriveSessionId(parsedB.modelId, parsedB);
		expect(idA).not.toBe(idB);
	});

	it("changes when only modelId differs", () => {
		const parsedA = makeParsed({ modelId: "deepseek/deepseek-v4-flash" });
		const parsedB = makeParsed({ modelId: "anthropic/claude-sonnet-5" });
		const idA = deriveSessionId(parsedA.modelId, parsedA);
		const idB = deriveSessionId(parsedB.modelId, parsedB);
		expect(idA).not.toBe(idB);
	});

	it("includes system prompt in the seed", () => {
		const parsedA = makeParsed({
			modelId: "test/model",
			context: {
				messages: [userMessage("Hi")],
				systemPrompt: ["prompt-a"],
			},
		});
		const parsedB = makeParsed({
			modelId: "test/model",
			context: {
				messages: [userMessage("Hi")],
				systemPrompt: ["prompt-b"],
			},
		});
		const idA = deriveSessionId(parsedA.modelId, parsedA);
		const idB = deriveSessionId(parsedB.modelId, parsedB);
		expect(idA).not.toBe(idB);
	});

	it("includes tools in the seed when present", () => {
		const parsedA = makeParsed({
			modelId: "test/model",
			context: {
				messages: [userMessage("Hi")],
				tools: [fakeTool("tool-a")],
			},
		});
		const parsedB = makeParsed({
			modelId: "test/model",
			context: {
				messages: [userMessage("Hi")],
				tools: [fakeTool("tool-b")],
			},
		});
		const idA = deriveSessionId(parsedA.modelId, parsedA);
		const idB = deriveSessionId(parsedB.modelId, parsedB);
		expect(idA).not.toBe(idB);
	});
});
