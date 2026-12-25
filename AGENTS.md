# ImiSpeech development

Use English for code, documentation and development instructions. Keep changes small and portable for Codex, Antigravity and other contributors.

## Run and verify

- Serve only `app/` with the README command. Static ES modules need no build or hosting SDK. Keep deployment configuration separate. Do not assume embedded frames allow recording, recognition or storage.
- Run `node --test` with Node 22 or newer for segmentation, timestamps and localized comparison.
- With the server running, run `python3 test/mobile.py` using Python with Playwright, Chromium and FFmpeg with the flite filter. The smoke test creates temporary synthetic speech and a fake microphone tone. It uses Chromium's actual media recorder, simulated URL responses and a stub recognizer. No speech provider is needed.
- On a real phone, check permission denial and retry, playback, switching clips, and manual comparison. Only test actual live recognition with consent. Pixel hardware, third-party podcast hosts, recognition providers and Sites iframe capabilities remain unverified.

Keep the browser recognizer behind `app/speech.mjs`. Its input is a locale and callback. Keep recorded audio out of it. Keep `compare.mjs` and `clips.mjs` usable without the DOM. Avoid introducing grades or interpreting text differences as speech errors.

## Repository workflow

For routine owner-authorized work in **arthow4n/imispeech** only, check the origin URL, working tree and live master before editing and again before publication. Preserve concurrent work. Stage only scoped files, inspect the diff and commit coherent tested checkpoints. After verification, push directly to master with a normal fast-forward push. No routine pull request is needed. Verify the resulting SHA with `git ls-remote origin refs/heads/master`. If master advances, integrate safely and retest. Never force push, change protections or bypass approval.

Keep credentials, personal data, private recordings, podcast audio, copyrighted third-party assets and raw conversations out of Git. Use only original, synthetic or explicitly licensed fixtures. Pushing code does not authorize deployment, billing or integrations.
