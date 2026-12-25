"""Optional Chromium smoke test. Run with the local server from README."""
import math
import shutil
import struct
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
    page.set_input_files("#file", tone)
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
    assert not errors, errors
    browser.close()
    print("Import, playback, recording, replay, manual comparison and layout passed.")
