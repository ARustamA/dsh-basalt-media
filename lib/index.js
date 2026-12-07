/**
 * Плагин DSH: инструмент `basalt_media_ask`, который отправляет видео или
 * картинку на локальный OpenAI-совместимый сервер с vision-входом (Basalt) и
 * возвращает агенту текст ответа. Нужен там, где у модели сессии нет
 * видео-входа: харнесс умеет прикреплять только картинки.
 * @module dsh-basalt-media
 */
import z from "@deepseek-ai/schemastery";

import { buildRequest, formatResult, mediaKind, parseResponse } from "./media.js";

export const name = "dsh-basalt-media";
export const inject = ["tools"];

export const Config = z.object({
	baseUrl: z.string().default("http://127.0.0.1:8090/v1"),
	model: z.string().default("qwen4-35b-a3b"),
	timeoutMs: z.natural().default(900000),
	maxTokens: z.natural().default(1200),
	temperature: z.number().default(0.3),
	reasoningEffort: z.union(["none", "low", "medium", "high", "xhigh"]).default("none"),
});

const TOOL_NAME = "basalt_media_ask";

const DESCRIPTION = [
	"Ask a local vision-capable OpenAI-compatible server (Basalt) about a video or image file on this machine.",
	"Use it when the session model itself cannot take video input: the server reads the file natively,",
	"sampling video frames itself, and returns the answer as text. Prefer it over extracting frames with ffmpeg",
	"and reading them one by one, because the server keeps the temporal order of the frames.",
	"Ask a concrete question about what is visible; the server answers from the frames only and does not hear audio.",
	"Supported files: mp4, mov, m4v, webm, mkv, avi, mpg, mpeg, png, jpg, jpeg, webp, gif, bmp.",
	"Paths must be absolute. For long videos lower `fps` and `max_frames` to get the first token sooner.",
].join(" ");

const PARAMETERS = {
	type: "object",
	additionalProperties: false,
	required: ["path", "question"],
	properties: {
		path: {
			type: "string",
			description: "Absolute path to the video or image file on this machine.",
		},
		question: {
			type: "string",
			description: "What to ask about the media. Ask for visible facts; the server does not hear audio.",
		},
		fps: {
			type: "number",
			description: "Video only: frames per second to sample. The server default is 2.",
		},
		max_frames: {
			type: "integer",
			description: "Video only: upper bound on sampled frames.",
		},
		max_tokens: {
			type: "integer",
			description: "Answer length cap. Defaults to the plugin's maxTokens.",
		},
	},
};

const OUTPUT_SCHEMA = {
	type: "object",
	additionalProperties: false,
	required: ["kind", "answer", "seconds"],
	properties: {
		kind: { type: "string", enum: ["video", "image"], description: "What kind of media was read." },
		answer: { type: "string", description: "The server's answer." },
		reasoning: { type: "string", description: "The server's thinking text, when it sent one." },
		prompt_tokens: { oneOf: [{ type: "integer" }, { type: "null" }], description: "Prompt tokens, media included." },
		completion_tokens: { oneOf: [{ type: "integer" }, { type: "null" }], description: "Answer tokens." },
		seconds: { type: "number", description: "Wall time of the request." },
		tok_per_s: { oneOf: [{ type: "number" }, { type: "null" }], description: "Answer tokens per second." },
	},
};

/**
 * @param {unknown} _args - аргументы вызова (не используются в отрисовке).
 * @param {Record<string, unknown>} value - канонический результат.
 * @returns {{type: string, text: string}[]} блоки контента для модели.
 */
function render(_args, value) {
	const lines = [String(value.answer ?? "")];
	const reasoning = value.reasoning;
	if (typeof reasoning === "string" && reasoning.trim() !== "") {
		lines.push("", "— thinking —", reasoning);
	}
	const meta = [
		String(value.kind ?? ""),
		`${value.prompt_tokens ?? "?"} prompt tokens`,
		`${value.completion_tokens ?? "?"} answer tokens`,
		`${value.seconds ?? "?"}s`,
	];
	if (typeof value.tok_per_s === "number") meta.push(`${value.tok_per_s} tok/s`);
	lines.push("", `[${meta.join(" · ")}]`);
	return [{ type: "text", text: lines.join("\n") }];
}

/**
 * @param {Record<string, unknown>} args - аргументы модели.
 * @returns {{card: string, title: string, kind: string, rawInput: Record<string, unknown>}} карточка вызова.
 */
function presentCall(args) {
	return {
		card: "generic",
		title: "Ask the vision server about media",
		kind: "other",
		rawInput: args,
	};
}

/**
 * @param {unknown} args - аргументы модели.
 * @param {{signal?: AbortSignal}} exec - контекст выполнения.
 * @param {object} config - настройки плагина.
 * @returns {Promise<object>} канонический результат.
 */
async function execute(args, exec, config) {
	const input = args ?? {};
	const path = typeof input.path === "string" ? input.path : "";
	const question = typeof input.question === "string" ? input.question : "";
	const fps = typeof input.fps === "number" ? input.fps : undefined;
	const maxFrames = typeof input.max_frames === "number" ? input.max_frames : undefined;
	const maxTokens = typeof input.max_tokens === "number" ? input.max_tokens : config.maxTokens;
	const kind = mediaKind(path);
	const body = buildRequest({
		path,
		question,
		fps,
		maxFrames,
		maxTokens,
		temperature: config.temperature,
		reasoningEffort: config.reasoningEffort,
		model: config.model,
	});
	const timeout = AbortSignal.timeout(config.timeoutMs);
	const signal = exec?.signal === undefined ? timeout : AbortSignal.any([exec.signal, timeout]);
	const endpoint = `${String(config.baseUrl).replace(/\/+$/, "")}/chat/completions`;
	const started = Date.now();
	let response;
	try {
		response = await fetch(endpoint, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
			signal,
		});
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(`basalt_media_ask: no answer from ${config.baseUrl} (${reason}). Start the vision server and check baseUrl.`);
	}
	if (!response.ok) {
		const detail = await response.text().catch(() => "");
		throw new Error(`basalt_media_ask: ${config.baseUrl} answered HTTP ${response.status}: ${detail.slice(0, 400)}`);
	}
	const payload = await response.json();
	const parsed = parseResponse(payload);
	return formatResult({ kind, ...parsed, seconds: (Date.now() - started) / 1000 });
}

/**
 * Регистрирует инструмент на `ctx.tools`.
 * @param {{tools: {register: (definition: object) => unknown}}} ctx - контекст cordis.
 * @param {object} config - настройки плагина.
 * @returns {void}
 */
export function apply(ctx, config) {
	ctx.tools.register({
		name: TOOL_NAME,
		description: DESCRIPTION,
		parameters: PARAMETERS,
		output: { schema: OUTPUT_SCHEMA, render },
		timeoutMs: config.timeoutMs,
		execute: (args, exec) => execute(args, exec, config),
		presentCall,
	});
}
