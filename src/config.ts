import { getEnvApiKey } from "@oh-my-pi/pi-ai";
import type { ServerConfig } from "./types";
import { agentTools } from "./tools/index";

const PROVIDER_ENV_MAP: Record<string, string[]> = {
	anthropic: ["ANTHROPIC_API_KEY"],
	openai: ["OPENAI_API_KEY"],
	google: ["GOOGLE_API_KEY", "GEMINI_API_KEY"],
	"google-gemini-cli": ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
	openrouter: ["OPENROUTER_API_KEY"],
	xai: ["XAI_API_KEY"],
	deepseek: ["DEEPSEEK_API_KEY"],
	groq: ["GROQ_API_KEY"],
	mistral: ["MISTRAL_API_KEY"],
	together: ["TOGETHER_API_KEY"],
	fireworks: ["FIREWORKS_API_KEY"],
	cerebras: ["CEREBRAS_API_KEY"],
};

function buildGetApiKey(): (provider: string) => string | undefined {
	return (provider: string): string | undefined => {
		// Global override
		const global = process.env.OMP_API_KEY;
		if (global) return global;

		// Explicit provider→env map
		const envNames = PROVIDER_ENV_MAP[provider];
		if (envNames) {
			for (const name of envNames) {
				const val = process.env[name];
				if (val) return val;
			}
		}

		// Fallback: pi-ai's own env resolver (covers all catalog providers)
		return getEnvApiKey(provider);
	};
}

const DEFAULT_SYSTEM_PROMPT = [
	"You are a helpful assistant with access to shell, file read, and file write tools.",
	"Use them when needed to accomplish the user's request. Be concise and accurate.",
];

export function loadConfig(): ServerConfig {
	const bind = process.env.OMP_BIND ?? "127.0.0.1:4000";

	const tokensRaw = process.env.OMP_BEARER_TOKENS ?? "sk-1234";
	const bearerTokens = tokensRaw
		.split(",")
		.map(t => t.trim())
		.filter(t => t.length > 0);

	const defaultProvider = process.env.OMP_DEFAULT_PROVIDER ?? "anthropic";
	const defaultModel = process.env.OMP_DEFAULT_MODEL || undefined;

	const promptRaw = process.env.OMP_AGENT_SYSTEM_PROMPT;
	const agentSystemPrompt = promptRaw
		? promptRaw.split("\n").filter(l => l.trim().length > 0)
		: DEFAULT_SYSTEM_PROMPT;

	const maxTurnsRaw = process.env.OMP_AGENT_MAX_TURNS;
	const agentMaxTurns = maxTurnsRaw ? Number.parseInt(maxTurnsRaw, 10) || 25 : 25;

	return {
		bind,
		bearerTokens,
		version: "0.1.0",
		defaultProvider,
		defaultModel,
		agentSystemPrompt,
		agentMaxTurns,
		agentTools,
		getApiKey: buildGetApiKey(),
	};
}
