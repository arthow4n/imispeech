# ImiSpeech development

Use English for code, documentation and development instructions. Keep changes small and portable for Codex, Antigravity and other contributors.

## Run and verify

- Serve the portable interface as described in README. Keep hosting-specific code in hosting/ and Site identity outside this repository. Run `node hosting/build.mjs` to generate dist/server/index.js.
- Run `node --test` with Node 22 or newer for clipping, localized comparison, routing, timed captions and the feed adapter.
- Run `python3 test/mobile.py` from the root with Playwright, Chromium and FFmpeg with flite. The test serves source files in memory, simulates RSS and an enclosure with synthetic speech, and uses real Chromium recording, replay and Whisper inference. No external audio is requested.
- Run `python3 test/pixel.py` with the same tools for the Chromium Pixel 9 emulation profile. It decodes the synthetic Swedish sample into a WAV microphone input, denies and grants access, interrupts a model request and checks retry on the same take. This does not cover physical Android hardware.
- For offline model testing set SPEECH_CACHE to a directory containing node_modules/@huggingface/transformers/dist from 3.8.1 and models/Xenova/whisper-tiny for the English test or models/onnx-community/kb-whisper-tiny-ONNX for the Swedish test with the upstream tokenizer, processor and config JSON files plus onnx/encoder_model_quantized.onnx and onnx/decoder_model_merged_quantized.onnx.
- For a clean mobile HTTP test, put production app files in a temporary directory alongside the original Transformers.js runtime files in engine/ and the Swedish weights and JSON files under engine/onnx-community/kb-whisper-tiny-ONNX/resolve/main/. Run `APP_DIR=/absolute/path python3 test/first_use.py`. It starts a loopback test server, loads the actual files into a new Chromium profile without request interception, and tests both the FLEURS recording and the relative RSS enclosure. Keep large model assets outside Git.
- Verify microphone permission denial, retry and replay on a real phone when available. Test the authenticated deployment separately from the portable interface. Never assume embedded frames support recording, workers or storage.

Keep inference behind app/speech.mjs. Pass local blobs to the worker adapter, never to an external provider. Preserve automatic transcription from the same take and neutral comparisons. Keep compare.mjs and clips.mjs independent of the DOM.

## Repository workflow

For routine owner-authorized work in **arthow4n/imispeech** only, check the origin URL, working tree and live master before editing and again before publication. Preserve concurrent work. Stage only scoped files, inspect the diff and commit coherent tested checkpoints. After verification, push directly to master with a normal fast-forward push. No routine pull request is needed. Verify the resulting SHA with `git ls-remote origin refs/heads/master`. If master advances, integrate safely and retest. Never force push, change protections or bypass approval.

Keep credentials, personal data, private recordings, podcast audio, copyrighted third-party assets and raw conversations out of Git. Use only original, synthetic or explicitly licensed fixtures. Pushing code does not authorize deployment, billing or integrations.
