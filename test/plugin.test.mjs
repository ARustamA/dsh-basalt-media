/**
 * Контракт плагина: метаданные cordis, регистрация инструмента и его вызов.
 * Сеть подменяется заглушкой globalThis.fetch, контекст — минимальным стендом.
 */
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";

import { apply, inject, name } from "../lib/index.js";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

function config(overrides = {}) {
	return {
		baseUrl: "http://127.0.0.1:8090/v1",
		model: "qwen4-35b-a3b",
		timeoutMs: 5000,
		maxTokens: 300,
		temperature: 0.3,
		reasoningEffort: "none",
		...overrides,
	};
}

function standInCtx() {
	const registered = [];
	return {
		registered,
		tools: {
			register(definition) {
				registered.push(definition);
				return () => {};
			},
		},
	};
}

function toolOf(overrides) {
	const ctx = standInCtx();
	apply(ctx, config(overrides));
	assert.equal(ctx.registered.length, 1);
	return ctx.registered[0];
}

function jsonResponse(payload, status = 200) {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { "content-type": "application/json" },
	});
}

test("метаданные плагина: имя и инъекция", () => {
	assert.equal(name, "dsh-basalt-media");
	assert.deepEqual(inject, ["tools"]);
});

test("apply регистрирует инструмент basalt_media_ask", () => {
	const tool = toolOf();
	assert.equal(tool.name, "basalt_media_ask");
	assert.ok(tool.description.length > 80, "описание должно объяснять, когда звать инструмент");
	assert.equal(tool.timeoutMs, 5000);
});

test("схема параметров и вывода укладывается в поддерживаемое подмножество", () => {
	const tool = toolOf();
	const parameters = tool.parameters;
	assert.equal(parameters.type, "object");
	assert.equal(parameters.additionalProperties, false);
	assert.deepEqual(parameters.required, ["path", "question"]);
	assert.deepEqual(Object.keys(parameters.properties).sort(), ["fps", "max_frames", "max_tokens", "path", "question"]);
	for (const property of Object.values(parameters.properties)) {
		assert.ok(["string", "number", "integer"].includes(property.type));
		assert.equal(typeof property.description, "string");
	}
	const output = tool.output.schema;
	assert.equal(output.type, "object");
	assert.equal(output.additionalProperties, false);
	for (const key of output.required) {
		assert.ok(key in output.properties, `required "${key}" должен быть в properties`);
	}
});

test("execute: видео уходит на chat/completions и возвращает ответ", async () => {
	const tool = toolOf();
	let seen;
	globalThis.fetch = async (url, init) => {
		seen = { url, init };
		return jsonResponse({
			choices: [{ message: { content: "мужчина в лодке" } }],
			usage: { prompt_tokens: 12154, completion_tokens: 42 },
		});
	};
	const value = await tool.execute(
		{ path: "C:\\clip.mp4", question: "что в кадре?", fps: 1, max_frames: 16 },
		{ signal: undefined },
	);
	assert.equal(seen.url, "http://127.0.0.1:8090/v1/chat/completions");
	assert.equal(seen.init.method, "POST");
	assert.equal(seen.init.headers["content-type"], "application/json");
	const body = JSON.parse(seen.init.body);
	assert.equal(body.model, "qwen4-35b-a3b");
	assert.equal(body.max_tokens, 300);
	assert.equal(body.messages[0].content[0].type, "video_url");
	assert.equal(body.messages[0].content[0].video_url.fps, 1);
	assert.equal(value.kind, "video");
	assert.equal(value.answer, "мужчина в лодке");
	assert.equal(value.prompt_tokens, 12154);
	assert.equal(value.completion_tokens, 42);
	assert.equal(typeof value.seconds, "number");
});

test("execute: max_tokens из аргументов перекрывает конфиг", async () => {
	const tool = toolOf();
	let body;
	globalThis.fetch = async (_url, init) => {
		body = JSON.parse(init.body);
		return jsonResponse({ choices: [{ message: { content: "ok" } }] });
	};
	await tool.execute({ path: "a.png", question: "q", max_tokens: 900 }, {});
	assert.equal(body.max_tokens, 900);
});

test("execute: baseUrl с хвостовым слэшем не ломает адрес", async () => {
	const tool = toolOf({ baseUrl: "http://127.0.0.1:8090/v1/" });
	let url;
	globalThis.fetch = async (u) => {
		url = u;
		return jsonResponse({ choices: [{ message: { content: "ok" } }] });
	};
	await tool.execute({ path: "a.png", question: "q" }, {});
	assert.equal(url, "http://127.0.0.1:8090/v1/chat/completions");
});

test("execute: недоступный сервер даёт понятную ошибку", async () => {
	const tool = toolOf();
	globalThis.fetch = async () => {
		throw new Error("ECONNREFUSED");
	};
	await assert.rejects(
		tool.execute({ path: "a.png", question: "q" }, {}),
		/no answer from http:\/\/127\.0\.0\.1:8090\/v1 \(ECONNREFUSED\)/,
	);
});

test("execute: HTTP-ошибка содержит статус и тело", async () => {
	const tool = toolOf();
	globalThis.fetch = async () => new Response("model is loading", { status: 503 });
	await assert.rejects(
		tool.execute({ path: "a.png", question: "q" }, {}),
		/HTTP 503: model is loading/,
	);
});

test("execute: неподдерживаемый файл отклоняется до запроса", async () => {
	const tool = toolOf();
	let called = false;
	globalThis.fetch = async () => {
		called = true;
		return jsonResponse({ choices: [{ message: { content: "ok" } }] });
	};
	await assert.rejects(tool.execute({ path: "notes.txt", question: "q" }, {}), /unsupported media type/);
	assert.equal(called, false, "запрос не должен уходить");
});

test("execute: пустой ответ сервера отклоняется", async () => {
	const tool = toolOf();
	globalThis.fetch = async () => jsonResponse({ choices: [{ message: { content: "   " } }] });
	await assert.rejects(tool.execute({ path: "a.png", question: "q" }, {}), /carried no text/);
});

test("execute: сигнал отмены пробрасывается в fetch", async () => {
	const tool = toolOf();
	const controller = new AbortController();
	let signal;
	globalThis.fetch = async (_url, init) => {
		signal = init.signal;
		return jsonResponse({ choices: [{ message: { content: "ok" } }] });
	};
	await tool.execute({ path: "a.png", question: "q" }, { signal: controller.signal });
	assert.ok(signal instanceof AbortSignal);
	controller.abort();
	assert.equal(signal.aborted, true, "отмена вызывающего должна останавливать запрос");
});

test("render: сначала ответ, в конце метрики", () => {
	const tool = toolOf();
	const blocks = tool.output.render({}, {
		kind: "video",
		answer: "мужчина в лодке",
		seconds: 6.5,
		prompt_tokens: 12154,
		completion_tokens: 288,
		tok_per_s: 44.3,
	});
	assert.equal(blocks.length, 1);
	assert.equal(blocks[0].type, "text");
	assert.ok(blocks[0].text.startsWith("мужчина в лодке"));
	assert.match(blocks[0].text, /12154 prompt tokens/);
	assert.match(blocks[0].text, /44\.3 tok\/s/);
});

test("render: размышление показывается отдельным блоком", () => {
	const tool = toolOf();
	const [block] = tool.output.render({}, {
		kind: "image",
		answer: "кот",
		reasoning: "сначала посмотрел на уши",
		seconds: 1,
		prompt_tokens: 10,
		completion_tokens: 5,
		tok_per_s: 5,
	});
	assert.match(block.text, /сначала посмотрел на уши/);
});

test("presentCall: карточка вызова содержит входные аргументы", () => {
	const tool = toolOf();
	const view = tool.presentCall({ path: "C:\\clip.mp4", question: "q" });
	assert.equal(view.card, "generic");
	assert.equal(typeof view.title, "string");
	assert.equal(view.rawInput.path, "C:\\clip.mp4");
});
