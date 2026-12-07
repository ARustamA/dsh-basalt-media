/**
 * Контракт чистых помощников: определение типа медиа, сборка запроса,
 * разбор ответа, формат результата. Сеть и файлы не трогаются.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildRequest, formatResult, mediaKind, parseResponse } from "../lib/media.js";

const BASE = {
	model: "qwen4-35b-a3b",
	maxTokens: 300,
	temperature: 0.3,
	reasoningEffort: "none",
};

test("mediaKind: видео по расширению, регистр не важен", () => {
	assert.equal(mediaKind("C:\\clip.MP4"), "video");
	assert.equal(mediaKind("/tmp/a.webm"), "video");
	assert.equal(mediaKind("C:\\clip.mov"), "video");
});

test("mediaKind: картинка по расширению", () => {
	assert.equal(mediaKind("E:\\models\\flex41_face.png"), "image");
	assert.equal(mediaKind("photo.JPEG"), "image");
});

test("mediaKind: неизвестный тип и пустой путь отклоняются", () => {
	assert.throws(() => mediaKind("notes.txt"), /unsupported media type/);
	assert.throws(() => mediaKind("noextension"), /unsupported media type/);
	assert.throws(() => mediaKind(""), /non-empty string/);
	assert.throws(() => mediaKind(undefined), /non-empty string/);
});

test("buildRequest: видео уходит как video_url с fps и max_frames", () => {
	const body = buildRequest({
		...BASE,
		path: "C:\\clip.mp4",
		question: "что в кадре?",
		fps: 1,
		maxFrames: 16,
	});
	assert.equal(body.model, "qwen4-35b-a3b");
	assert.equal(body.stream, false);
	assert.equal(body.max_tokens, 300);
	assert.equal(body.temperature, 0.3);
	assert.equal(body.reasoning_effort, "none");
	const content = body.messages[0].content;
	assert.equal(content[0].type, "video_url");
	assert.equal(content[0].video_url.url, "C:\\clip.mp4");
	assert.equal(content[0].video_url.fps, 1);
	assert.equal(content[0].video_url.max_frames, 16);
	assert.deepEqual(content[1], { type: "text", text: "что в кадре?" });
});

test("buildRequest: картинка уходит как image_url без видео-полей", () => {
	const body = buildRequest({ ...BASE, path: "E:\\a.png", question: "что это?" });
	const media = body.messages[0].content[0];
	assert.equal(media.type, "image_url");
	assert.equal(media.image_url.url, "E:\\a.png");
	assert.equal("video_url" in media, false);
});

test("buildRequest: без fps и max_frames поля не добавляются", () => {
	const body = buildRequest({ ...BASE, path: "C:\\clip.mp4", question: "q" });
	const video = body.messages[0].content[0].video_url;
	assert.deepEqual(Object.keys(video), ["url"]);
});

test("buildRequest: пустой вопрос отклоняется", () => {
	assert.throws(() => buildRequest({ ...BASE, path: "C:\\clip.mp4", question: "   " }), /question must be a non-empty string/);
	assert.throws(() => buildRequest({ ...BASE, path: "C:\\clip.mp4" }), /question must be a non-empty string/);
});

test("buildRequest: reasoning_effort не добавляется, когда не задан", () => {
	const body = buildRequest({ ...BASE, reasoningEffort: undefined, path: "C:\\clip.mp4", question: "q" });
	assert.equal("reasoning_effort" in body, false);
});

test("parseResponse: читает ответ, размышление и usage", () => {
	const parsed = parseResponse({
		choices: [{ message: { content: "лодка", reasoning_content: "думал" } }],
		usage: { prompt_tokens: 12154, completion_tokens: 42 },
	});
	assert.equal(parsed.answer, "лодка");
	assert.equal(parsed.reasoning, "думал");
	assert.equal(parsed.promptTokens, 12154);
	assert.equal(parsed.completionTokens, 42);
});

test("parseResponse: без usage токены null, а не undefined", () => {
	const parsed = parseResponse({ choices: [{ message: { content: "x" } }] });
	assert.equal(parsed.promptTokens, null);
	assert.equal(parsed.completionTokens, null);
});

test("parseResponse: пустой ответ отклоняется", () => {
	assert.throws(() => parseResponse({ choices: [{ message: { content: "  ", reasoning_content: "" } }] }), /carried no text/);
	assert.throws(() => parseResponse({ choices: [] }), /carried no choices/);
	assert.throws(() => parseResponse({}), /carried no choices/);
});

test("formatResult: считает tok/s и округляет секунды", () => {
	const value = formatResult({
		kind: "video",
		answer: "лодка",
		reasoning: "",
		promptTokens: 100,
		completionTokens: 50,
		seconds: 2.3456,
	});
	assert.equal(value.kind, "video");
	assert.equal(value.answer, "лодка");
	assert.equal(value.seconds, 2.35);
	assert.equal(value.tok_per_s, 21.3);
	assert.equal("reasoning" in value, false);
});

test("formatResult: без токенов tok/s равен null", () => {
	const value = formatResult({ kind: "image", answer: "x", reasoning: "y", promptTokens: null, completionTokens: null, seconds: 0 });
	assert.equal(value.tok_per_s, null);
	assert.equal(value.reasoning, "y");
	assert.equal(value.seconds, 0);
});
