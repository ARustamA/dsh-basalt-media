/**
 * Живая проверка на настоящем сервере. По умолчанию пропускается, чтобы `npm test`
 * не зависел от запущенного Basalt. Включается переменными окружения:
 *
 *   BASALT_MEDIA_LIVE=1 \
 *   BASALT_MEDIA_VIDEO=C:\path\to\clip.mp4 \
 *   BASALT_MEDIA_IMAGE=E:\path\to\picture.png \
 *   BASALT_MEDIA_BASE_URL=http://127.0.0.1:8090/v1 \
 *   BASALT_MEDIA_MODEL=qwen4-35b-a3b \
 *   node --test test/live.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { apply } from "../lib/index.js";

const live = process.env.BASALT_MEDIA_LIVE === "1";
const baseUrl = process.env.BASALT_MEDIA_BASE_URL ?? "http://127.0.0.1:8090/v1";
const model = process.env.BASALT_MEDIA_MODEL ?? "qwen4-35b-a3b";
const video = process.env.BASALT_MEDIA_VIDEO;
const image = process.env.BASALT_MEDIA_IMAGE;

function tool() {
	const registered = [];
	apply({ tools: { register: (definition) => (registered.push(definition), () => {}) } }, {
		baseUrl,
		model,
		timeoutMs: 900000,
		maxTokens: 400,
		temperature: 0.3,
		reasoningEffort: "none",
	});
	return registered[0];
}

test("живой сервер отвечает на вопрос по видео", { skip: !live || !video }, async () => {
	const value = await tool().execute({ path: video, question: "Что происходит в видео? Опиши по кадрам.", fps: 1, max_frames: 16 }, {});
	console.log("video:", value);
	assert.equal(value.kind, "video");
	assert.ok(value.answer.trim().length > 20, "ответ должен быть содержательным");
	assert.ok(value.prompt_tokens > 0);
});

test("живой сервер отвечает на вопрос по картинке", { skip: !live || !image }, async () => {
	const value = await tool().execute({ path: image, question: "Что на картинке? Одно предложение." }, {});
	console.log("image:", value);
	assert.equal(value.kind, "image");
	assert.ok(value.answer.trim().length > 10);
});
