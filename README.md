# dsh-basalt-media

Плагин для [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness): добавляет агенту инструмент
`basalt_media_ask`, который отправляет **видео или картинку** на локальный OpenAI-совместимый сервер с
vision-входом (например, [Basalt](https://github.com/jesdga95/basalt)) и возвращает ответ текстом.

## Зачем

Харнесс умеет прикреплять к модели только картинки (`input: [text, image]`), видео-входа у него нет.
Модель Qwen4-35B-A3B видео принимает нативно, но только если запрос уходит на сервер, который это умеет.
Плагин даёт агенту один инструмент вместо обходного пути «нарезать кадры через ffmpeg и читать их по одному»:
сервер сам сэмплирует кадры (по умолчанию 2 кадра/с), сохраняет их порядок и отвечает одним текстом.

## Инструмент

`basalt_media_ask(path, question, fps?, max_frames?, max_tokens?)`

| параметр | что это |
|---|---|
| `path` | абсолютный путь к файлу на этой машине |
| `question` | вопрос про то, что видно в кадре (сервер не слышит звук) |
| `fps` | только видео: кадров в секунду (дефолт сервера — 2) |
| `max_frames` | только видео: верхняя граница числа кадров |
| `max_tokens` | длина ответа; по умолчанию `maxTokens` из конфига |

Поддерживаемые файлы: `mp4 mov m4v webm mkv avi mpg mpeg` (видео), `png jpg jpeg webp gif bmp` (картинки).

Ответ инструмента: `kind`, `answer`, `reasoning` (если сервер прислал размышление), `prompt_tokens`,
`completion_tokens`, `seconds`, `tok_per_s`.

## Установка

```sh
dsh plugin add github:ARustamA/dsh-basalt-media
```

Локально из папки:

```sh
dsh plugin add file:/путь/к/dsh-basalt-media
```

## Настройки

Задаются в `cordis.patch.yml` профиля (значения ниже — по умолчанию):

```yaml
- insert:
    - id: basalt-media
      name: dsh-basalt-media
      config:
        baseUrl: http://127.0.0.1:8090/v1
        model: qwen4-35b-a3b
        timeoutMs: 900000
        maxTokens: 1200
        temperature: 0.3
        reasoningEffort: none
```

| ключ | смысл |
|---|---|
| `baseUrl` | адрес OpenAI-совместимого сервера (без `/chat/completions`) |
| `model` | имя модели на сервере |
| `timeoutMs` | предел ожидания одного запроса |
| `maxTokens` | длина ответа по умолчанию |
| `temperature` | температура выборки |
| `reasoningEffort` | `none` — без размышления (быстрее), `low`/`medium`/`high`/`xhigh` — с ним |

Сервер должен быть запущен и иметь vision-вход. Для Basalt это `--vision dynamic` (по умолчанию) и, для видео,
FFmpeg shared-библиотеки рядом с `basalt.exe` или в `PATH`.

## Тесты

```sh
npm test                      # 27 тестов: чистые функции и контракт инструмента
```

Живая проверка на запущенном сервере (по умолчанию пропускается):

```sh
BASALT_MEDIA_LIVE=1 \
BASALT_MEDIA_VIDEO=C:\path\to\clip.mp4 \
BASALT_MEDIA_IMAGE=C:\path\to\picture.png \
node --test test/live.test.mjs
```

## English

A DeepSeek Harness plugin that adds one tool, `basalt_media_ask`, which sends a video or image file to a local
OpenAI-compatible vision server (Basalt) and returns the answer as text. It exists because the harness can attach
only images to a model, while the model itself reads video natively through such a server. Configure `baseUrl`,
`model` and the sampling defaults in `cordis.patch.yml`; run `npm test` for the unit suite.

## Лицензия

MIT — см. [LICENSE](LICENSE).
