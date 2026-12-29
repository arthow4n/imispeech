# Audio and text sources

The application license covers the project code. Each source below has its own terms. The public repository contains only the two pre-existing WAV fixtures. Preparation tools keep all new audio and prepared text outside the code repository.

## Portable samples

- `app/swedish.wav` and its transcript come from [Google FLEURS](https://huggingface.co/datasets/google/fleurs), Swedish development split, file 10929469410384465728.wav. Alexis Conneau, Min Ma, Simran Khanuja, Yu Zhang, Vera Axelrod, Siddharth Dalmia, Jason Riesa, Clara Rivera and Ankur Bapna (2022), [FLEURS](https://arxiv.org/abs/2205.12446). The recording was converted to 16-bit mono PCM at 16 kHz. The text is unchanged. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- `app/everyday.wav` contains two original phrases synthesized with [Piper sv_SE-nst-medium](https://huggingface.co/rhasspy/piper-voices/blob/main/sv/sv_SE/nst/medium/MODEL_CARD). The accompanying RSS marks the example as synthetic.

## Optional listening library

- [NST Swedish ASR Database](https://www.nb.no/sprakbanken/ressurskatalog/en/oai-nb-no-sbr-56/), National Library of Norway, [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Swedish speakers read supplied scripts. The collection uses only selected sentences, with quiet edges trimmed, mic rumble reduced and levels adjusted before MP3 conversion. The scripts stay separate from the recordings. No speaker profile is required.
- [KBLab RixVox](https://huggingface.co/datasets/KBLab/rixvox/tree/9b2b6066ee184faf436363ff0823f2e465ccfb31), National Library of Sweden, Faton Rekathati (2023), [Finding Speeches in the Riksdag’s Debates](https://kb-labb.github.io/posts/2023-02-15-finding-speeches-in-the-riksdags-debates/). Källa: Sveriges riksdag. [Parliament's terms](https://www.riksdagen.se/sv/om-webbplatsen/rattigheter-for-bild-film-och-webb-tv/). The pinned original RixVox edition is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Parliamentary protocols can differ from the spoken words. The prepared excerpts use individually checked timings and captions, trimming, filtering, level changes and MP3 conversion.

## Swedish stories

[Valda berättelser](https://librivox.org/valda-beraettelser-by-selma-lagerloef/), Selma Lagerlöf (1858–1940), edited by Jules Mauritzson, read by Anna Sofia Andersson for LibriVox. The [recordings](https://librivox.org/pages/public-domain/) and [printed edition](https://www.gutenberg.org/ebooks/51440) are in the US public domain. Check the terms applicable where you use them. Only *Morbror Ruben* and *Silvergruvan* from the publisher-linked [Internet Archive item](https://archive.org/details/valda_berattelser_2304_librivox) are indexed. The original recordings stay on the archive. The browser requests them directly with ordinary cross-origin checks.

A book match requires a unique, complete printed sentence, quiet edges, useful duration and agreement with the local recognizer after normalizing case and punctuation. We check both the decoded passage and a quieter Opus copy with the same trimming as a recorded take. Dialogue marks, footnotes and leading paragraph dashes are removed for display. The preparation model is also used during practice. Agreement is a selection heuristic and cannot establish recognition accuracy on other speech.

We also exclude known unstable cuts. The opening sentence at 24.2 seconds in *Morbror Ruben* produced different word endings across repeated browser captures of the same speech.

## Other imports

A timed source can supply machine captions. Imported text and words inferred from the user's own audio keep distinct labels. The optional Meny catalog contains only [publisher RSS](https://public-api.sr.se/rss/meny) metadata. No Sveriges Radio audio is included or relayed.

## Recognition dependencies

The Swedish model is the [ONNX conversion](https://huggingface.co/onnx-community/kb-whisper-tiny-ONNX) of [KB-Whisper Tiny](https://huggingface.co/KBLab/kb-whisper-tiny) from the National Library of Sweden. The upstream model is Apache 2.0. The conversion identifies that base model without specifying a separate license. Other languages use [Whisper Tiny](https://huggingface.co/Xenova/whisper-tiny). The browser downloads the pinned dependencies on demand. See [speech software and licenses](app/licenses.txt) for the runtime notices.
