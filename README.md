# ImiSpeech

Practice a short stretch of spoken Swedish. Tap **Listen**, then **Record** and say the line. Pause or tap **Stop** to finish. The bottom controls stay in place while the words appear.

The screen highlights differences automatically. **Hear both** plays the reference followed by your take. **Try again** keeps the last result visible until new words arrive. **Prev** and **Next** play another clip when you choose. Recognition can mishear either voice. A transcript alone cannot assess pronunciation.

## Find speech

- **Clips** opens the library. You can search, save a phrase, slow it down or hide the words while listening. There is no required order.
- **Swedish stories** opens two Swedish readings from [LibriVox](https://librivox.org/valda-beraettelser-by-selma-lagerloef/). The book page and its [podcast feed](https://librivox.org/rss/17645) both work as links. The prepared edition checks individual passages against the printed book and requests only the selected audio and nearby context when the archive supports ranges. An identical local MP3 gets the same passages after a file check on the device.
- **Add audio** accepts a browser-readable HTTPS podcast page that advertises its RSS feed, the feed itself, a direct audio link or a local file you have permission to use. Timed captions take priority. Otherwise the app finds pauses, offers playable cuts and transcribes the selected clip on the device. It prepares up to two neighboring clips while you practice. Check the audio before practicing. Quiet edges alone cannot identify music, overlapping voices or sentence endings.
- Meny i P1 links lead to publisher listening and titles when the catalog is accessible. ImiSpeech cannot import that audio. Other web pages without a supported feed, restricted downloads and incompatible files may also be unavailable.

Your takes and imported files stay in browser memory and clear on reload. The browser can remember bookmarks for built-in clips. Opening links contacts the source. The first listen or automatic transcription downloads speech software and weights, about 100 MB for Swedish and 65 MB for other supported languages. Recognition works locally without a key. You can record and replay while feedback loads. If the download fails, **Retry feedback** reuses the same take.

## Run locally

From the repository root, run `python3 -m http.server 3000 --bind 127.0.0.1 --directory app` and open [localhost](http://127.0.0.1:3000/). Microphone access needs localhost or HTTPS and browser permission.

The portable checkout includes one licensed Swedish news sentence and an original synthetic RSS example at `/practice.rss`. Larger speech collections and prepared book indexes are separate build inputs. See [development and verification](AGENTS.md) for the repeatable build, tests and hosting adapter. [Sources and rights](SOURCES.md) lists credits and limits.
