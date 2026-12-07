/**
 * Чистые помощники инструмента `basalt_media_ask`: определение типа медиа,
 * сборка запроса к OpenAI-совместимому серверу, разбор ответа и формат
 * результата. Ни сети, ни файловой системы, ни зависимостей.
 * @module dsh-basalt-media/media
 */

const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".mpg", ".mpeg"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"]);

/**
 * Тип медиа по расширению файла.
 * @param {unknown} filePath - путь к файлу.
 * @returns {"video" | "image"} что это за медиа.
 * @throws {Error} пустой путь или неподдерживаемое расширение.
 */
export function mediaKind(filePath) {
	const value = typeof filePath === "string" ? filePath.trim() : "";
	if (value === "") throw new Error("path must be a non-empty string");
	const dot = value.lastIndexOf(".");
	const extension = dot === -1 ? "" : value.slice(dot).toLowerCase();
	if (VIDEO_EXTENSIONS.has(extension)) return "video";
	if (IMAGE_EXTENSIONS.has(extension)) return "image";
	const known = [...VIDEO_EXTENSIONS, ...IMAGE_EXTENSIONS].join(", ");
	throw new Error(`unsupported media type "${extension || "(no extension)"}": expected one of ${known}`);
}

/**
 * Тело запроса `POST /chat/completions` с медиа-частью и вопросом.
 * @param {object} input - параметры вызова и настройки.
 * @returns {object} тело запроса без `stream`.
 */
export function buildRequest(input) {
	const { path, question, fps, maxFrames, maxTokens, temperature, reasoningEffort, model } = input;
	const kind = mediaKind(path);
	const text = typeof question === "string" ? question.trim() : "";
	if (text === "") throw new Error("question must be a non-empty string");
	const media = kind === "video"
		? {
			type: "video_url",
			video_url: {
				url: path,
				...(typeof fps === "number" ? { fps } : {}),
				...(typeof maxFrames === "number" ? { max_frames: maxFrames } : {}),
			},
		}
		: { type: "image_url", image_url: { url: path } };
	const body = {
		model,
		messages: [{ role: "user", content: [media, { type: "text", text }] }],
		max_tokens: maxTokens,
		temperature,
		stream: false,
	};
	if (reasoningEffort !== undefined && reasoningEffort !== null) body.reasoning_effort = reasoningEffort;
	return body;
}

/**
 * Разбор ответа сервера.
 * @param {unknown} payload - JSON ответа.
 * @returns {{answer: string, reasoning: string, promptTokens: number | null, completionTokens: number | null}}
 * @throws {Error} в ответе нет choices или нет текста.
 */
export function parseResponse(payload) {
	const choices = payload?.choices;
	if (!Array.isArray(choices) || choices.length === 0) throw new Error("the server answer carried no choices");
	const message = choices[0]?.message ?? {};
	const answer = typeof message.content === "string" ? message.content : "";
	const reasoning = typeof message.reasoning_content === "string" ? message.reasoning_content : "";
	const usage = payload?.usage ?? {};
	const promptTokens = Number.isFinite(usage.prompt_tokens) ? usage.prompt_tokens : null;
	const completionTokens = Number.isFinite(usage.completion_tokens) ? usage.completion_tokens : null;
	if (answer.trim() === "" && reasoning.trim() === "") throw new Error("the server answer carried no text");
	return { answer, reasoning, promptTokens, completionTokens };
}

/**
 * Канонический результат инструмента.
 * @param {object} input - разобранный ответ и время запроса.
 * @returns {object} значение, совместимое со схемой вывода.
 */
export function formatResult(input) {
	const { kind, answer, reasoning, promptTokens, completionTokens, seconds } = input;
	const tokPerSecond = completionTokens !== null && seconds > 0
		? Math.round((completionTokens / seconds) * 10) / 10
		: null;
	return {
		kind,
		answer,
		...(typeof reasoning === "string" && reasoning.trim() !== "" ? { reasoning } : {}),
		prompt_tokens: promptTokens,
		completion_tokens: completionTokens,
		seconds: Math.round(seconds * 100) / 100,
		tok_per_s: tokPerSecond,
	};
}
