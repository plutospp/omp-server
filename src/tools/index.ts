import type { TSchema } from "@oh-my-pi/pi-ai";
import type { AgentTool, AgentToolResult } from "@oh-my-pi/pi-agent-core";
import { spawn } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const shellTool: AgentTool = {
	name: "shell",
	description: "Run a shell command and return its stdout and stderr.",
	label: "Shell",
	intent: "omit",
	approval: "exec",
	parameters: {
		type: "object",
		properties: {
			command: { type: "string", description: "The shell command to execute" },
			cwd: { type: "string", description: "Working directory (optional)" },
			timeout: { type: "number", description: "Timeout in milliseconds (default 30000)" },
		},
		required: ["command"],
	} as TSchema,
	async execute(toolCallId, params, signal): Promise<AgentToolResult> {
		const { command, cwd, timeout = 30000 } = params as { command: string; cwd?: string; timeout?: number };
		try {
			const result = await new Promise<{ stdout: string; stderr: string; code: number | null }>((resolve, reject) => {
				const proc = spawn(command, { shell: true, cwd, timeout, signal });
				let stdout = "";
				let stderr = "";
				proc.stdout.on("data", (d: Buffer) => { stdout += d.toString(); });
				proc.stderr.on("data", (d: Buffer) => { stderr += d.toString(); });
				proc.on("error", reject);
				proc.on("close", (code) => resolve({ stdout, stderr, code }));
			});
			const parts: string[] = [];
			if (result.stdout) parts.push(result.stdout);
			if (result.stderr) parts.push(`[stderr]\n${result.stderr}`);
			parts.push(`[exit code: ${result.code}]`);
			return { content: [{ type: "text", text: parts.join("\n") }] };
		} catch (err: unknown) {
			return { content: [{ type: "text", text: `Error: ${err instanceof Error ? err.message : String(err)}` }], isError: true };
		}
	},
};

const readFileTool: AgentTool = {
	name: "read_file",
	description: "Read a file and return its contents as text.",
	label: "Read File",
	intent: "omit",
	approval: "read",
	parameters: {
		type: "object",
		properties: {
			path: { type: "string", description: "Path to the file to read" },
		},
		required: ["path"],
	} as TSchema,
	async execute(toolCallId, params): Promise<AgentToolResult> {
		const { path } = params as { path: string };
		try {
			const content = await readFile(path, "utf-8");
			return { content: [{ type: "text", text: content }] };
		} catch (err: unknown) {
			return { content: [{ type: "text", text: `Error reading file: ${err instanceof Error ? err.message : String(err)}` }], isError: true };
		}
	},
};

const writeFileTool: AgentTool = {
	name: "write_file",
	description: "Write content to a file, creating parent directories as needed.",
	label: "Write File",
	intent: "omit",
	approval: "write",
	parameters: {
		type: "object",
		properties: {
			path: { type: "string", description: "Path to the file to write" },
			content: { type: "string", description: "Content to write" },
		},
		required: ["path", "content"],
	} as TSchema,
	async execute(toolCallId, params): Promise<AgentToolResult> {
		const { path, content } = params as { path: string; content: string };
		try {
			await mkdir(dirname(path), { recursive: true });
			await writeFile(path, content, "utf-8");
			return { content: [{ type: "text", text: `Wrote ${content.length} bytes to ${path}` }] };
		} catch (err: unknown) {
			return { content: [{ type: "text", text: `Error writing file: ${err instanceof Error ? err.message : String(err)}` }], isError: true };
		}
	},
};

export const agentTools: AgentTool[] = [shellTool, readFileTool, writeFileTool];
