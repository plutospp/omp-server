import { discoverAuthStorage, loadCliExtensionProviders } from "@oh-my-pi/pi-coding-agent/sdk";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { getProjectDir } from "@oh-my-pi/pi-utils";
import type { Model, Api } from "@oh-my-pi/pi-ai";
import { loadConfig } from "./config";
import { OmpModelCatalog } from "./model-resolver";
import { startServer } from "./server";
import type { HookAPI } from "@oh-my-pi/pi-coding-agent/extensibility/hooks";

let serverHandle: any;

async function startOmpServer() {
	if (serverHandle) return;

	const authStorage = await discoverAuthStorage();

	try {
		const settings = await Settings.init({ cwd: getProjectDir() });
		const modelRegistry = new ModelRegistry(authStorage);
		await modelRegistry.refresh();
		await loadCliExtensionProviders(modelRegistry, settings, getProjectDir());
		const catalog = new OmpModelCatalog();
		catalog.rebuild(modelRegistry.getAvailable());

		const runtime = {
			resolveModel: (modelId: string) => catalog.resolve(modelId),
			listModels: () => catalog.list(),
			getApiKeyResolver: (model: Model<Api>, sessionId: string) =>
				modelRegistry.resolver(model, sessionId),
		};

		const config = loadConfig(runtime);
		serverHandle = startServer(config);
		console.log(`omp-server v${config.version} listening on ${serverHandle.url}`);

		const timer = setInterval(async () => {
			try {
				await authStorage.pollExternalChanges();
				await modelRegistry.refresh();
				catalog.rebuild(modelRegistry.getAvailable());
			} catch (err) {
				console.error("Failed to refresh model catalog:", err);
			}
		}, 15 * 60 * 1000);
		timer.unref();

		let shuttingDown = false;
		async function shutdown(): Promise<void> {
			if (shuttingDown) return;
			shuttingDown = true;
			clearInterval(timer);
			if (serverHandle) {
				await serverHandle.close();
			}
			await authStorage.close();
			process.exit(0);
		}
		process.once("SIGINT", shutdown);
		process.once("SIGTERM", shutdown);
	} catch (err) {
		await authStorage.close();
		throw err;
	}
}

export default function(pi: HookAPI) {
	startOmpServer().catch(err => {
		pi.logger.error("Failed to start omp-server", err);
	});
}

if (import.meta.main) {
	startOmpServer().catch(err => {
		console.error(err);
		process.exit(1);
	});
}
