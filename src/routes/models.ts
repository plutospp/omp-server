import type { ServerConfig } from "../types";
import { json } from "../http";

export function handleModelsList(config: ServerConfig): Response {
	const models = config.listModels();
	const data = models.map((m) => ({
		id: `${m.provider}/${m.id}`,
		object: "model" as const,
		created: 0,
		owned_by: m.provider,
		api: m.api,
		name: m.name,
		context_length: m.contextWindow,
		max_output_tokens: m.maxTokens,
		reasoning: m.reasoning,
		input: m.input,
		supported_endpoint_types: ["openai"],
	}));
	return json(200, { object: "list", data });
}
