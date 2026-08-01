import type { Api, Model } from "@oh-my-pi/pi-ai";
import { getBundledModel, getBundledModels, getBundledProviders, type GeneratedProvider } from "@oh-my-pi/pi-catalog/models";
import type { ServerConfig } from "./types";

type ModelResolverConfig = Pick<ServerConfig, "defaultProvider" | "defaultModel">;

/** Preferred canonical providers, searched before the rest of the catalog. */
const PREFERRED = [
	"anthropic",
	"openai",
	"google",
	"google-gemini-cli",
	"openrouter",
	"xai",
	"deepseek",
	"groq",
	"mistral",
];

/** Look up a model by id across every bundled provider. */
function scanById(id: string): Model<Api> | undefined {
	const allProviders = getBundledProviders();
	const ordered = [
		...PREFERRED.filter(p => allProviders.includes(p as never)),
		...allProviders.filter(p => !PREFERRED.includes(p as never)),
	];
	for (const provider of ordered) {
		const found = getBundledModels(provider as unknown as GeneratedProvider).find(m => m.id === id);
		if (found) return found;
	}
	return undefined;
}

export function resolveModel(modelId: string, config: ModelResolverConfig): Model<Api> | undefined {
	const id = modelId || config.defaultModel;
	if (!id) return undefined;

	// "provider/model-id" form. On a miss, fall through: aggregator ids embed a
	// slash in the model id itself (e.g. "qwen/qwen3.7-plus" under provider
	// "zenmux"), so the first-segment split is only a hint.
	const slashIdx = id.indexOf("/");
	if (slashIdx > 0) {
		const provider = id.slice(0, slashIdx);
		const model = id.slice(slashIdx + 1);
		const resolved = getBundledModel(provider as unknown as GeneratedProvider, model);
		if (resolved) return resolved;
	}

	const fromDefault = getBundledModel(config.defaultProvider as unknown as GeneratedProvider, id);
	if (fromDefault) return fromDefault;

	return scanById(id);
}

const LIST_PROVIDERS = ["anthropic", "openai", "google", "openrouter"] as const;

export function listModels(_config: ModelResolverConfig): Model<Api>[] {
	const seen = new Set<string>();
	const result: Model<Api>[] = [];
	const push = (m: Model<Api>) => {
		const key = `${m.provider}/${m.id}`;
		if (!seen.has(key)) {
			seen.add(key);
			result.push(m);
		}
	};
	for (const provider of LIST_PROVIDERS) {
		for (const m of getBundledModels(provider as unknown as GeneratedProvider)) push(m);
	}
	return result;
}
