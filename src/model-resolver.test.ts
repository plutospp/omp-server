import { describe, expect, test } from "bun:test";
import type { Api, Model } from "@oh-my-pi/pi-ai";
import { buildModelSnapshot, OmpModelCatalog } from "./model-resolver";

function makeModel(provider: string, id: string): Model<Api> {
	return {
		id,
		name: `${provider}/${id}`,
		api: "openai-chat" as Api,
		provider,
		baseUrl: `https://${provider}.example.com`,
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 128000,
		maxTokens: 8192,
		compat: undefined,
	};
}

describe("buildModelSnapshot", () => {
	test("two models from different providers sharing the same bare id both appear under distinct provider-qualified keys", () => {
		const a = makeModel("deepseek", "deepseek-v4-flash");
		const b = makeModel("alibaba-token-plan", "deepseek-v4-flash");
		const { models, byRequestId } = buildModelSnapshot([a, b]);
		expect(models).toHaveLength(2);
		expect(byRequestId.get("deepseek/deepseek-v4-flash")).toBe(a);
		expect(byRequestId.get("alibaba-token-plan/deepseek-v4-flash")).toBe(b);
	});

	test("a model whose provider is exactly omp-server is excluded from both list and resolve keys", () => {
		const server = makeModel("omp-server", "some-model");
		const real = makeModel("anthropic", "claude-sonnet-5");
		const { models, byRequestId } = buildModelSnapshot([server, real]);
		expect(models).toHaveLength(1);
		expect(models[0]).toBe(real);
		expect(byRequestId.has("omp-server/some-model")).toBe(false);
	});

	test("calling resolve with a bare unqualified id that matches no exact provider-slash-id key returns undefined", () => {
		const catalog = new OmpModelCatalog();
		catalog.rebuild([makeModel("deepseek", "deepseek-v4-flash")]);
		expect(catalog.resolve("deepseek-v4-flash")).toBeUndefined();
	});

	test("list output is sorted by provider then id", () => {
		const models = [
			makeModel("zeta", "model-a"),
			makeModel("alpha", "model-b"),
			makeModel("alpha", "model-a"),
			makeModel("beta", "model-a"),
		];
		const { models: sorted } = buildModelSnapshot(models);
		expect(sorted.map(m => `${m.provider}/${m.id}`)).toEqual([
			"alpha/model-a",
			"alpha/model-b",
			"beta/model-a",
			"zeta/model-a",
		]);
	});

	test("duplicate request IDs keep the first model encountered", () => {
		const first = makeModel("deepseek", "dup");
		const second = makeModel("deepseek", "dup");
		// Mutate second to be distinguishable
		second.name = "second";
		const { models, byRequestId } = buildModelSnapshot([first, second]);
		expect(models).toHaveLength(1);
		expect(models[0]).toBe(first);
		expect(byRequestId.get("deepseek/dup")).toBe(first);
	});
});

describe("OmpModelCatalog", () => {
	test("empty catalog resolves to undefined and lists empty", () => {
		const catalog = new OmpModelCatalog();
		expect(catalog.resolve("any/id")).toBeUndefined();
		expect(catalog.list()).toHaveLength(0);
	});

	test("rebuild replaces the snapshot completely", () => {
		const catalog = new OmpModelCatalog();
		catalog.rebuild([makeModel("a", "x")]);
		expect(catalog.list()).toHaveLength(1);
		catalog.rebuild([makeModel("b", "y")]);
		expect(catalog.list()).toHaveLength(1);
		expect(catalog.list()[0].provider).toBe("b");
		expect(catalog.resolve("a/x")).toBeUndefined();
	});
});
