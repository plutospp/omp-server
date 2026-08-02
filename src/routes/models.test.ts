import { describe, expect, it } from "bun:test";
import { handleModelsList } from "./models";
import type { Model, Api } from "@oh-my-pi/pi-ai";
import type { ServerConfig } from "../types";

function makeModel(provider: string, id: string, name: string, api: Api = "openai-responses"): Model<Api> {
	return {
		provider,
		id,
		name,
		api,
		contextWindow: 128000,
		maxTokens: 8192,
		reasoning: false,
		input: ["text", "image"],
	} as Model<Api>;
}

function makeConfig(models: Model<Api>[]): ServerConfig {
	return {
		resolveModel: () => undefined,
		listModels: () => models,
		getApiKeyResolver: () => () => "sk-test",
		bind: "127.0.0.1:4000",
		bearerTokens: [],
		version: "0.1.0",
		agentSystemPrompt: [],
		agentMaxTurns: 10,
		agentTools: [],
	} as ServerConfig;
}

describe("handleModelsList", () => {
	it("emits one row per model with provider-qualified id", async () => {
		const models = [
			makeModel("deepseek", "deepseek-v4-flash", "DeepSeek V4 Flash"),
			makeModel("anthropic", "claude-sonnet-5", "Claude Sonnet 5"),
		];
		const res = handleModelsList(makeConfig(models));
		expect(res.status).toBe(200);
		const body = (await res.json()) as { object: string; data: Array<Record<string, unknown>> };
		expect(body.object).toBe("list");
		expect(body.data).toHaveLength(2);
		expect(body.data[0].id).toBe("deepseek/deepseek-v4-flash");
		expect(body.data[1].id).toBe("anthropic/claude-sonnet-5");
	});

	it("includes all required metadata fields", async () => {
		const model = makeModel("test", "test-model", "Test Model", "openai-chat");
		const res = handleModelsList(makeConfig([model]));
		const body = (await res.json()) as { data: Array<Record<string, unknown>> };
		const row = body.data[0];
		expect(row.id).toBe("test/test-model");
		expect(row.object).toBe("model");
		expect(row.created).toBe(0);
		expect(row.owned_by).toBe("test");
		expect(row.api).toBe("openai-chat");
		expect(row.name).toBe("Test Model");
		expect(row.context_length).toBe(128000);
		expect(row.max_output_tokens).toBe(8192);
		expect(row.reasoning).toBe(false);
		expect(row.input).toEqual(["text", "image"]);
		expect(row.supported_endpoint_types).toEqual(["openai"]);
	});

	it("handles null context_window and max_tokens", async () => {
		const model = {
			provider: "sakana",
			id: "wakamoru",
			name: "Wakamoru",
			api: "openai-chat" as Api,
			contextWindow: null,
			maxTokens: null,
			reasoning: false,
			input: ["text"],
		} as Model<Api>;
		const res = handleModelsList(makeConfig([model]));
		const body = (await res.json()) as { data: Array<Record<string, unknown>> };
		expect(body.data[0].context_length).toBeNull();
		expect(body.data[0].max_output_tokens).toBeNull();
	});
});
