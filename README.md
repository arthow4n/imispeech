# ImiSpeech

Practice a short phrase from an episode you have permission to use. No account, build step, backend or API key is required.

```sh
python3 -m http.server 3000 --bind 127.0.0.1 --directory app
```

Open [localhost](http://127.0.0.1:3000/). Use HTTPS for microphone access on a separate phone.

- Choose a local episode or a public direct HTTPS audio link that allows cross-origin downloads. If a link fails, select the downloaded file. RSS feeds and episode web pages aren't supported.
- Tap a timestamp to play a clip. Enter expected words and mark them verified after checking the audio. Clips start without text. Editing verified words returns them to draft.
- Record locally for up to a minute and replay. Type what you hear, or start **live recognition** and speak again. The browser may send this separate live attempt to its speech provider. The app never submits recordings or episode audio. A link import contacts the audio host.
- Compare the two texts in any order. The locale defaults to Swedish (`sv-SE`). Enter another BCP 47 tag for recognition and word comparison. Differences may reflect transcription or word alignment. They cannot establish pronunciation quality.

Switching clips clears the take and transcript. Reference text stays with its clip until a new import or reload. The app keeps no persistent history.

## Limits

Automatic clips use pauses and quieter points in continuous audio. They can cut through sentences or include non-speech. The browser decodes the whole episode into memory at 16 kHz and uses the first channel for analysis and playback. Long files may exhaust phone memory. Formats and live recognition depend on the browser.

See [AGENTS.md](AGENTS.md) for tests and development.
