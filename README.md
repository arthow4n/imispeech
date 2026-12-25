# ImiSpeech

Listen to a short clip, record once and replay both voices. The same recording is transcribed automatically. Word differences are clues for dictation practice. Recognition can mishear either voice and cannot establish pronunciation quality.

## Practice

Tap **Play Swedish speech** to hear a real recording, then **Record locally**. Stop recording to compare the take with the supplied transcript.

Paste a browser-readable RSS link ending in .rss or .xml, a Meny i P1 link or a direct audio URL. The example podcast at `/practice.rss` contains one original episode with two synthetic Swedish phrases. The app also accepts local files. Use audio you have permission to practice with.

The selected clip uses publisher WebVTT cues when advertised and readable. Otherwise the app finds pauses and quieter cut points and transcribes the selected excerpt. Short cuts with quiet edges appear first. This heuristic cannot identify music, overlapping voices or complete sentences. Listen before practicing. Changing clips clears the current take.

## Audio credits

- `app/swedish.wav` and the accompanying transcript are from [Google FLEURS](https://huggingface.co/datasets/google/fleurs), Swedish development split, file 10929469410384465728.wav. Alexis Conneau, Min Ma, Simran Khanuja, Yu Zhang, Vera Axelrod, Siddharth Dalmia, Jason Riesa, Clara Rivera and Ankur Bapna (2022), [FLEURS](https://arxiv.org/abs/2205.12446). Licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The recording was converted to 16-bit mono PCM at 16 kHz. The text is unchanged. These assets retain their own license.
- `app/samples.mjs` contains original scripts synthesized with [Piper sv_SE-nst-medium](https://huggingface.co/rhasspy/piper-voices/blob/main/sv/sv_SE/nst/medium/MODEL_CARD). The same two recordings with a pause form `app/everyday.wav`. No broadcaster audio is included.

## Local development

Serve the portable interface with Python 3 and open [localhost](http://127.0.0.1:3000/).

```sh
python3 -m http.server 3000 --bind 127.0.0.1 --directory app
```

The optional Worker built with `node hosting/build.mjs` serves the same files and a bounded, fixed Meny RSS endpoint at `/meny`. Static hosting alone requires publisher cross-origin support. Audio downloads always go directly from the browser to the host. The sampled Meny enclosures did not advertise cross-origin access in HEAD responses. If import fails, use the publisher link to listen, choose a permitted local file or try the Swedish samples. The browser decodes a full episode in memory at 16 kHz and uses the first channel. Long files can exceed phone memory.

## Speech and privacy

The Worker streams fixed versions of Transformers.js, WebAssembly and quantized Whisper weights under `/engine/`. It only requests known runtime and model files and forwards no browser headers. On static hosts without this route the browser loads the runtime from jsDelivr and weights from Hugging Face directly. Swedish uses [KB-Whisper Tiny](https://huggingface.co/onnx-community/kb-whisper-tiny-ONNX) from the National Library of Sweden (about 150 MB on first use including the runtime). Other languages use multilingual Whisper Tiny (about 65 MB). These hosts receive download requests. Audio stays in the browser. No account or key is needed for inference. Use HTTPS or localhost for microphone access. The BCP 47 locale defaults to sv-SE. Recognition quality varies by language, hardware and audio. Retry reuses the captured audio. Reloading clears the practice session.

See [AGENTS.md](AGENTS.md) for checks and repository workflow.

For private hosting, an optional saved list keeps the last 50 episode titles, dates and publisher links available during feed outages. Run `python3 hosting/catalog.py path/to/meny.xml` on a permitted publisher RSS export, then `node hosting/build.mjs --with-catalog`. Keep generated data out of public Git. The app labels the saved list and still requests audio directly from the publisher.
