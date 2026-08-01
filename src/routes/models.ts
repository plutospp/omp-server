import type { ServerConfig } from "../types";
import { json } from "../http";
import { listModels } from "../model-resolver";

export function handleModelsList(config: ServerConfig): Response {
	const models = listModels(config);
	const data = models.map((m) => ({
		id: m.id,
		object: "model" as const,
		created: 0,
		owned_by: m.provider,
	}));
	return json(200, { object: "list", data });
}
