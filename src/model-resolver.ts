import type { Api, Model } from "@oh-my-pi/pi-ai";

/**
 * Pure snapshot builder. Filters out this server's own `omp-server` provider,
 * deduplicates by canonical `"${provider}/${id}"` selector (first occurrence
 * wins), and returns models sorted by provider then id for stable ordering.
 */
export function buildModelSnapshot(models: Iterable<Model<Api>>): {
	models: Model<Api>[];
	byRequestId: Map<string, Model<Api>>;
} {
	const byRequestId = new Map<string, Model<Api>>();
	for (const model of models) {
		if (model.provider === "omp-server") continue;
		const requestId = `${model.provider}/${model.id}`;
		if (!byRequestId.has(requestId)) {
			byRequestId.set(requestId, model);
		}
	}
	const modelsArray = Array.from(byRequestId.values());
	modelsArray.sort((a, b) => {
		const providerCmp = a.provider.localeCompare(b.provider);
		if (providerCmp !== 0) return providerCmp;
		return a.id.localeCompare(b.id);
	});
	return { models: modelsArray, byRequestId };
}

export class OmpModelCatalog {
	#snapshot: { models: Model<Api>[]; byRequestId: Map<string, Model<Api>> };

	constructor() {
		this.#snapshot = buildModelSnapshot([]);
	}

	rebuild(models: Iterable<Model<Api>>): void {
		this.#snapshot = buildModelSnapshot(models);
	}

	resolve(modelId: string): Model<Api> | undefined {
		return this.#snapshot.byRequestId.get(modelId);
	}

	list(): readonly Model<Api>[] {
		return this.#snapshot.models;
	}
}
