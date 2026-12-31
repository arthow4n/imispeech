# ImiSpeech development

Use English for the repository, code, documentation and instructions. Keep the core portable for Codex, Antigravity and other contributors. Preserve one screen for listening, recording a single take, automatic feedback, replay and another try. Keep language configuration in BCP 47. Never infer accent or pronunciation quality from a transcript.

## Verify

- Run `node --test` with Node 22 or newer. This covers localized comparison, timing, clip boundaries, feed routing, caption grouping, source matching and the fixed hosting adapter. Run `node hosting/build.mjs` for a dependency-free static build in `dist/public` and a Worker module in `dist/server/index.js`.
- For browser tests use Python 3.10+, Playwright with a Pixel 9 profile, Chromium and FFmpeg with flite. Set `SPEECH_CACHE` to the absolute directory described below. Run `python3 test/browser.py`. The tests start a temporary loopback server and inject WAV fixtures into Chromium’s virtual mic. They use actual playback, MediaRecorder, model inference and the same-take retry. No external media requests are needed.
- For the prepared build run `python3 test/browser.py --app dist/public --archive`. This optional flag contacts the Internet Archive for the two reviewed, public-domain Swedish readings. Use it only with the prepared index. It exercises both the raw RSS and normal book page URL. Use `--cases first recovery` to limit testing to Swedish speech.
- Run `python3 test/secure_worker.py` after building to exercise the exact Worker over HTTPS loopback with fresh downloads and real clipboard paste. Use Node 24+, Playwright, Linux Chromium, FFmpeg, OpenSSL and NSS certutil. Optional `--archive` requires the prepared readings. Add `--reading /absolute/path/to/03.mp3` to test both local edition matching and uncaptioned long audio with that chapter. This test uses a temporary browser home and trust store. If your environment requires an approved network CA, point `TEST_NETWORK_CA` at its PEM file. No system trust settings change.
- The browser tests cover emulation. Check microphone policy, storage, worker loading, first use and cold/warm inference on the actual private deployment and a physical phone when available. Distinguish emulation and service-authenticated checks from visitor sign-in and hardware tests.

### Phone checks

Keep Listen, Record, Previous and Next in stable positions within thumb reach. Change emphasis with the task. Never start the microphone on playback completion. An explicit skip can play its destination. Use at least 48 CSS pixels for a touch target and keep the controls clear of device insets.

- The browser suite hit-tests the controls, checks positions before and after feedback, exercises both stopping modes, and checks cancellation even when microphone access arrives late. The `pcm` case tests the audio worklet on the same Chromium fixture with MediaRecorder unavailable. The `touch` case covers browsing and import recovery.
- Set `SCREEN_DIR` to a temporary directory **outside Git** for optional rendered screenshots of the speech fixtures. Check long phrases, highlighted differences, permission errors, larger text and short landscape screens. Keep test screenshots and recordings out of commits.
- Optional cross-browser checks use `python3 test/stream.py webkit` or `python3 test/stream.py firefox` with the prepared build, `SPEECH_CACHE`, Playwright's browser and its system libraries. Firefox needs an audio output, which can be virtual. Set `TEST_BROWSER_BIN` only for a compatible alternate executable. These tests feed the first reviewed Swedish clip through a Web Audio MediaStream. They check the actual recording, playback and recognition paths. Chromium's separate fixture tests browser microphone permissions.

The interaction draws on [Pixel Recorder](https://support.google.com/pixelphone/answer/16267367?hl=en) for deliberate capture, [Voice Memos](https://support.apple.com/en-gb/guide/iphone/iph4d2a39a3b/27/ios/27) for visible recording state, [Podcasts](https://support.apple.com/guide/iphone/play-podcasts-on-iphone-iph3a22707a5/ios) for reachable playback and queue access, and [Android accessibility guidance](https://developer.android.com/guide/topics/ui/accessibility/apps) for target sizing.

### Test cache

The offline test cache holds unmodified `@huggingface/transformers` 3.8.1 runtime files under `node_modules/@huggingface/transformers/dist` and local weights under `models/onnx-community/kb-whisper-tiny-ONNX` and `models/Xenova/whisper-tiny`. Check the revisions and files in `app/checkpoint.mjs` and `hosting/worker.mjs`. When upgrading the runtime update the WASM cache name, size and integrity in `app/model.mjs`. Include the listed JSON files and each model's `onnx/` subdirectory. Swedish uses the q8 encoder with an fp16 merged decoder. The multilingual model uses q8 for both. Offline tests copy the UI to a temporary directory and point the same-origin adapter at those files. Keep models out of Git.

## Prepare optional collections

Use only the sources in [SOURCES.md](SOURCES.md) and keep the reviewed inputs outside Git. No preparation is required for a learner.

1. Run `python3 tools/voices.py --download` to fetch the metadata and first 288 MiB of the CC0 Swedish speech archive into ignored `dist/sources`. The script checks hashes and extracts selected recordings in memory. Use `--cache /absolute/folder` for an existing cache. Optionally add `--debates /private/path/checked.json` for checked RixVox selections. Each entry is a four-element array containing the reviewed file index, start and end seconds, and verbatim caption. The script creates the private MP3, VTT, RSS and library files in `dist/voices`.
2. To rebuild the book index place the linked edition's plain UTF-8 text in `stories.txt` and only the reviewed 64 kbps chapters in `03.mp3` and `01.mp3` in an external folder. Use `MODEL_ROOT=/absolute/path/to/models/ TRANSFORMERS_PATH=/absolute/path/to/transformers.node.mjs node tools/readings.mjs /absolute/folder`. The script uses FFmpeg with libopus, ffprobe and the local Swedish recognizer, checks the full chapter hashes, saves a resumable local cache and generates `dist/readings.json`. Inspect matches and listen to representative clips after source or recognition changes.
3. Run `node hosting/build.mjs --with-voices --with-readings`. Use only the flags for inputs present. Optional `--with-catalog` embeds the bounded Meny metadata fallback prepared by `python3 hosting/catalog.py /path/to/authorized-feed.xml`. Preserve private generated inputs with the private distribution for reproducible updates. Run `node hosting/dev.mjs` for a loopback instance of the resulting Worker when developing outside managed hosting.

## Architecture and privacy

Keep comparison, acoustics, clip selection and caption processing independent of the DOM. `app/speech.mjs` is the narrow worker adapter. Only local samples enter it. Capture uses MediaRecorder where available. The mono AudioWorklet fallback has a bounded in-memory buffer and uses the same recognizer. The portable app uses jsDelivr and Hugging Face for model software and weights. The hosted Worker serves a fixed list of dependency URLs under `/engine/` and a bounded public metadata adapter at `/meny`. Never add a general proxy, forward credentials or upload recordings. Generic episodes decode in browser memory. Large or unsupported files can exceed phone limits.

Keep Site identity and hosting credentials outside this repository. Build and test the source separately from any private deployment. Preserve the owner's current access settings and a working rollback version. An explicit request to publish code does not authorize deployment, billing or integrations.

## Repository workflow

For owner-authorized routine work in **arthow4n/imispeech** check the origin URL, working tree and live master before editing and again before publication. Preserve concurrent changes. Stage only scoped files, inspect the diff and commit coherent tested milestones. Follow the current request's branch instructions. For routine work without a branch override, the owner prefers normal fast-forward pushes to master without a pull request. When a separate branch is requested, push only that branch and coordinate integration. Verify the exact remote head with `git ls-remote`. Never force push, weaken protection or bypass approval.

Keep credentials, personal data, recordings of users, broadcast audio, copyrighted third-party assets, raw conversations and private preparation artifacts out of public Git. Use only synthetic, original or explicitly licensed test fixtures.
