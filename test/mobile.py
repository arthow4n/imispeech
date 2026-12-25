"""Optional Chromium smoke test. Run with the local server from README."""
import math
import shutil
import struct
import subprocess
import tempfile
import wave
from pathlib import Path
from playwright.sync_api import sync_playwright

with tempfile.TemporaryDirectory() as folder, sync_playwright() as driver:
    tone = Path(folder) / "tone.wav"
    with wave.open(str(tone), "wb") as audio:
        audio.setparams((1, 2, 48000, 0, "NONE", "NONE"))
        audio.writeframes(b"".join(struct.pack("<h", int(6000 * math.sin(i / 18)))
                                   for i in range(96000)))
    speech = Path(folder) / "episode.wav"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
                    "flite=text='The morning train is leaving the station now.':voice=slt",
                    "-af", "apad=pad_dur=1", "-ar", "16000", str(speech)], check=True)
    with wave.open(str(speech), "rb") as source:
        params = source.getparams()
        phrase = source.readframes(params.nframes)
        duration = params.nframes / params.framerate
    with wave.open(str(speech), "wb") as target:
        target.setparams(params)
        target.writeframes(phrase * 3)
    browser = driver.chromium.launch(executable_path=shutil.which("chromium"), args=[
        "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        f"--use-file-for-fake-audio-capture={tone}",
    ])
    page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True,
                            has_touch=True)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(5000)
    page.goto("http://127.0.0.1:3000/")
    page.set_input_files("#file", speech)
    page.wait_for_selector("#clips button")
    buttons = page.locator("#clips button")
    print(duration, buttons.all_text_contents())
    assert buttons.count() == 3
    page.fill("#expected", "The morning train is leaving the station now.")
    page.check("#verified")
    buttons.nth(1).tap()
    page.wait_for_function("document.querySelector('#reference').currentTime > 0.1")
    assert page.input_value("#expected") == ""
    assert duration - 1.6 < page.locator("#reference").evaluate("a => a.duration") < duration
    buttons.first.tap()
    assert page.is_checked("#verified")
    page.set_input_files("#file", tone)
    page.get_by_text("1 clip ·", exact=False).wait_for()
    page.fill("#expected", "Hej världen!")

    def replay(selector):
        page.locator(selector).evaluate("audio => audio.play()")
        page.wait_for_function("s => document.querySelector(s).currentTime > 0.1", arg=selector)

    replay("#reference")
    page.tap("#record")
    page.get_by_text("Stop recording").wait_for()
    page.wait_for_timeout(1200)
    page.tap("#record")
    page.wait_for_selector("#take")
    replay("#take")
    page.fill("#heard", "Hej igen")
    assert page.locator("tbody").inner_text().count("Different") == 1
    for width in [390, 320, 1024]:
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator("summary").click()
    page.route("https://example.test/episode", lambda route: route.fulfill(
        path=speech, headers={"Access-Control-Allow-Origin": "*"}))
    page.fill("#url", "https://example.test/episode")
    page.click("#download")
    page.get_by_text("3 clips ·", exact=False).wait_for()
    page.route("https://example.test/blocked", lambda route: route.abort())
    page.fill("#url", "https://example.test/blocked")
    page.click("#download")
    page.get_by_text("Link unavailable.", exact=False).wait_for()
    # Stub only the browser recognizer. Never contact a speech provider in tests.
    page.add_init_script("""window.SpeechRecognition = class {
      start() {
        window.testLocale = this.lang
        setTimeout(() => this.onresult({results: [[{transcript: 'Hej där'}]]}), 10)
      }
      abort() {}
    }""")
    page.reload()
    assert page.evaluate("window.testLocale === undefined")
    page.tap("#live")
    page.get_by_text("Recognized live (sv-SE)").wait_for()
    assert page.input_value("#heard") == "Hej där"
    assert page.evaluate("window.testLocale") == "sv-SE"
    assert not errors, errors
    browser.close()
    print("Import, playback, recording, replay, manual comparison and layout passed.")
