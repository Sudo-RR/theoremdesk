// Models reached through the providers' own command-line agents, so a
// Claude or ChatGPT plan (not only an API key) can run TheoremDesk's
// structured steps (Draft the Paper, the New Project Wizard):
//   Claude Code   claude -p, print mode, every tool switched off, the answer
//                 validated against a JSON schema (--json-schema)
//   Codex         codex exec, read-only sandbox, --output-schema
// They answer only: neither can change files or run commands. Each request
// is one process; nothing is kept between requests.

import { execFile, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ChatMessage, ChatOptions, ChatReply } from './llm';
import { JsonModel } from './wizard';

export type CliAgent = 'claude' | 'codex';

/** The executable for a command-line agent, preferring a real .exe on Windows. */
export function findCli(name: CliAgent, platform: NodeJS.Platform = process.platform): Promise<string | undefined> {
	return new Promise((resolve) => {
		execFile(platform === 'win32' ? 'where' : 'which', [name], { windowsHide: true, timeout: 10_000 }, (error, stdout) => {
			if (error) {
				resolve(undefined);
				return;
			}
			const found = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
			resolve(platform === 'win32' ? found.find((f) => /\.exe$/i.test(f)) ?? found.find((f) => /\.(cmd|bat)$/i.test(f)) ?? found[0] : found[0]);
		});
	});
}

/**
 * The conversation as one prompt: the system text separately, worked
 * examples and earlier attempts marked, then the request.
 */
export function flatten(messages: ChatMessage[]): { system: string; prompt: string } {
	const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
	const rest = messages.filter((m) => m.role !== 'system');
	const textOf = (m: ChatMessage) => ('content' in m && typeof m.content === 'string' ? m.content : '');
	// The request is the last user message, or, when that is a retry
	// ("That answer was not usable: ..."), the user message before the
	// rejected answer. Pairs before the request are worked examples.
	let request = rest.map((m) => m.role).lastIndexOf('user');
	while (request >= 2 && /^That answer was not usable/.test(textOf(rest[request])) && rest[request - 1].role === 'assistant') {
		request -= 2;
	}
	const parts: string[] = [];
	for (let i = 0; i < rest.length; i++) {
		const m = rest[i];
		const text = textOf(m);
		if (i < request && m.role === 'user' && rest[i + 1]?.role === 'assistant' && i + 1 < request) {
			parts.push(`<example>\n<input>\n${text}\n</input>\n<answer>\n${textOf(rest[i + 1])}\n</answer>\n</example>`);
			i++;
		} else if (i === request) {
			parts.push(`<request>\n${text}\n</request>`);
		} else if (m.role === 'assistant') {
			parts.push(`<previous_answer>\n${text}\n</previous_answer>`);
		} else {
			parts.push(`<feedback>\n${text}\n</feedback>`);
		}
	}
	return { system, prompt: `${parts.join('\n\n')}\n\nAnswer the request only, as the instructions say. The examples show the expected form; don't copy their content.` };
}

/**
 * What an npm .cmd wrapper on Windows actually runs: its target script or
 * program. Running that directly passes arguments exactly; going through
 * cmd.exe can't quote JSON safely. A .js target runs with this runtime
 * (Node, or TheoremDesk's Electron as Node).
 */
export function resolveShim(cmdFile: string, text = fs.readFileSync(cmdFile, 'utf8')): { file: string; args: string[]; env: NodeJS.ProcessEnv } | undefined {
	const dir = path.dirname(cmdFile);
	const targets = [...text.matchAll(/"([^"]+\.(?:js|cjs|mjs|exe))"/gi)]
		.map((m) => m[1].replace(/%~?dp0%?\\?/gi, `${dir}\\`))
		.filter((t) => !/(^|[\\/])node(\.exe)?$/i.test(t));
	const target = targets[targets.length - 1];
	if (!target) {
		return undefined;
	}
	const file = path.isAbsolute(target) ? target : path.join(dir, target);
	return /\.exe$/i.test(file)
		? { file, args: [], env: {} }
		: { file: process.execPath, args: [file], env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {} };
}

function run(cmd: string, args: string[], input: string, cwd: string, timeoutMs: number, signal?: AbortSignal): Promise<{ code: number; stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		let file = cmd;
		let prefix: string[] = [];
		let env: NodeJS.ProcessEnv = {};
		if (/\.(cmd|bat)$/i.test(cmd)) {
			const shim = resolveShim(cmd);
			if (!shim) {
				reject(new Error(`can't tell what ${cmd} runs; install the agent's standalone version`));
				return;
			}
			({ file, env } = shim);
			prefix = shim.args;
		}
		const child = spawn(file, [...prefix, ...args], { cwd, windowsHide: true, signal, env: { ...process.env, ...env } });
		let stdout = '';
		let stderr = '';
		const timer = setTimeout(() => child.kill(), timeoutMs);
		child.stdout.on('data', (d) => (stdout += d));
		child.stderr.on('data', (d) => (stderr += d));
		child.on('error', (e) => {
			clearTimeout(timer);
			reject(e);
		});
		child.on('close', (code) => {
			clearTimeout(timer);
			resolve({ code: code ?? 1, stdout, stderr });
		});
		child.stdin.end(input);
	});
}

/** A plain sentence for a failed run, including the usual cause: not signed in. */
export function explainCliFailure(name: CliAgent, output: string): string {
	const label = name === 'claude' ? 'Claude Code' : 'Codex';
	if (/log ?in|sign ?in|authenticat|unauthori[sz]ed|401|api key/i.test(output)) {
		return `${label} isn't signed in. Run \`${name}\` once in a terminal and sign in with your ${name === 'claude' ? 'Claude' : 'ChatGPT'} plan, then try again.`;
	}
	if (/rate.?limit|usage limit|429|quota/i.test(output)) {
		return `${label} reached its usage limit for now. Try later, or choose another model.`;
	}
	return `${label} failed: ${output.trim().split(/\r?\n/).slice(-3).join(' ').slice(0, 400)}`;
}

export class CliJsonModel implements JsonModel {
	readonly model: string;

	constructor(
		readonly agent: CliAgent,
		private readonly exe: string,
		private readonly options: { model?: string; timeoutMs?: number } = {},
	) {
		this.model = agent === 'claude' ? 'Claude (your plan, via Claude Code)' : 'ChatGPT (your plan, via Codex)';
	}

	async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<ChatReply> {
		const { system, prompt } = flatten(messages);
		const work = fs.mkdtempSync(path.join(os.tmpdir(), `td-${this.agent}-`));
		const timeout = this.options.timeoutMs ?? 15 * 60_000;
		try {
			if (this.agent === 'claude') {
				const sys = path.join(work, 'system.md');
				fs.writeFileSync(sys, system);
				const args = ['-p', '--output-format', 'json', '--tools', '', '--disallowedTools', 'mcp__*', '--no-session-persistence', '--max-turns', '4', '--system-prompt-file', sys];
				if (options.jsonSchema) {
					args.push('--json-schema', JSON.stringify(options.jsonSchema.schema));
				}
				if (this.options.model) {
					args.push('--model', this.options.model);
				}
				args.push('Follow the instructions, using the material piped in as the input.');
				const r = await run(this.exe, args, prompt, work, timeout, options.signal);
				let out: { result?: string; structured_output?: unknown; is_error?: boolean; subtype?: string } | undefined;
				try {
					out = JSON.parse(r.stdout);
				} catch {
					throw new Error(explainCliFailure('claude', `${r.stderr}\n${r.stdout}`));
				}
				if (!out || out.is_error || r.code !== 0) {
					throw new Error(explainCliFailure('claude', `${out?.subtype ?? ''} ${out?.result ?? ''} ${r.stderr}`));
				}
				const content = out.structured_output !== undefined ? JSON.stringify(out.structured_output) : out.result ?? '';
				return { content, toolCalls: [], finishReason: 'stop' };
			}
			// Codex
			const outFile = path.join(work, 'answer.txt');
			const args = ['exec', '-', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '-o', outFile];
			if (options.jsonSchema) {
				const schemaFile = path.join(work, 'schema.json');
				fs.writeFileSync(schemaFile, JSON.stringify(options.jsonSchema.schema));
				args.push('--output-schema', schemaFile);
			}
			if (this.options.model) {
				args.push('--model', this.options.model);
			}
			const r = await run(this.exe, args, `${system}\n\n${prompt}`, work, timeout, options.signal);
			const content = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : '';
			if (r.code !== 0 || !content.trim()) {
				throw new Error(explainCliFailure('codex', `${r.stderr}\n${r.stdout}`));
			}
			return { content, toolCalls: [], finishReason: 'stop' };
		} finally {
			fs.rmSync(work, { recursive: true, force: true });
		}
	}
}
