import type { RuntimeModelConfig, ServerConfig } from "./types";
import { agentTools } from "./tools/index";

const DEFAULT_SYSTEM_PROMPT = [
	"You are a helpful assistant with access to shell, file read, and file write tools.",
	"Use them when needed to accomplish the user's request. Be concise and accurate.",
];

export function loadConfig(runtime: RuntimeModelConfig): ServerConfig {
	const bind = process.env.OMP_BIND ?? "127.0.0.1:4000";

	const tokensRaw = process.env.OMP_BEARER_TOKENS ?? "sk-1234";
	const bearerTokens = tokensRaw
		.split(",")
		.map(t => t.trim())
		.filter(t => t.length > 0);

	const promptRaw = process.env.OMP_AGENT_SYSTEM_PROMPT;
	const agentSystemPrompt = promptRaw
		? promptRaw.split("\n").filter(l => l.trim().length > 0)
		: DEFAULT_SYSTEM_PROMPT;

	const maxTurnsRaw = process.env.OMP_AGENT_MAX_TURNS;
	const agentMaxTurns = maxTurnsRaw ? Number.parseInt(maxTurnsRaw, 10) || 25 : 25;

	return {
		...runtime,
		bind,
		bearerTokens,
		version: "0.1.0",
		agentSystemPrompt,
		agentMaxTurns,
		agentTools,
	};
}
