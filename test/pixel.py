"""Production modules in Chromium's Pixel 9 profile. No broadcaster media requests."""
import base64
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from time import monotonic
from playwright.sync_api import sync_playwright

origin = "http://localhost"
root = Path(os.getenv("APP_DIR", "app"))
samples = json.loads((root / "samples.mjs").read_text().split("export const samples = ")[1])
with tempfile.TemporaryDirectory() as folder, sync_playwright() as driver:
    wav = Path(folder) / "mic.wav"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "mp3", "-i", "pipe:0",
                    "-af", "apad=pad_dur=2", "-ar", "48000", "-ac", "1", str(wav)],
                   input=base64.b64decode(samples[0][1]), check=True)
    browser = driver.chromium.launch(executable_path=shutil.which("chromium"), args=[
        "--use-fake-device-for-media-stream", f"--use-file-for-fake-audio-capture={wav}"])
    context = browser.new_context(**driver.devices["Pixel 9"])
    page = context.new_page()
    page.set_default_timeout(20000)
    errors, outbound = [], []
    page.on("pageerror",lambda error: errors.append(str(error)))
    page.on("requestfailed",lambda r: print("Network",r.url.split("?")[0][:80],r.failure))
    page.on("request",lambda r: outbound.append(r.method) if r.method != "GET" else None)
    def serve(route):
        path = route.request.url.split('/')[-1] or 'index.html'
        if "/engine/" in route.request.url:
            return route.fulfill(status=404)
        if path == "meny":
            return route.fulfill(body="""<rss><channel><item><title>Synthetic episode</title>
              <link>https://www.sverigesradio.se/avsnitt/test</link>
              <enclosure url="https://example.test/audio.mp3"/></item></channel></rss>""")
        route.fulfill(path=root / path)
    page.route(origin + "/**",serve)
    page.route("https://example.test/**", lambda r: r.abort())
    page.route("https://cdn.jsdelivr.net/**", lambda r:r.abort(),times=1)
    page.goto(origin)
    print(page.evaluate("[navigator.userAgent,innerWidth,innerHeight]"))
    page.tap("#download")
    page.locator("#episodes button").first.tap()
    page.wait_for_selector("#publisher")
    assert page.get_attribute("#publisher","href") == 'https://www.sverigesradio.se/avsnitt/test'
    assert page.is_visible("#file")
    page.tap("#starter")
    page.wait_for_selector("#reference")
    assert page.inner_text("#expected") == samples[0][0]
    def play(selector):
        page.locator(selector).evaluate('a => a.play()')
        page.wait_for_function("s => document.querySelector(s).currentTime > .1",arg=selector)
    play("#reference")
    context.grant_permissions([],origin=origin)
    page.tap("#record")
    page.get_by_text("Microphone access blocked.",exact=False).wait_for()
    assert not page.is_visible("#take")
    context.grant_permissions(["microphone"],origin=origin)
    def record():
        page.tap("#record")
        page.get_by_text("Stop recording").wait_for()
        page.wait_for_timeout(2100)
        page.tap("#record")
        page.wait_for_selector("#take")
    record()
    play("#take")
    page.wait_for_selector("#retryTake")
    print("Permission denied, granted, recorded, replayed, model offline:",page.inner_text("#status"))
    assert 'Speech download failed' in page.inner_text('#status')
    original = page.get_attribute("#take","src")
    if os.getenv("SPEECH_CACHE"):
        from model_cache import use_cache
        use_cache(page, os.environ["SPEECH_CACHE"], "onnx-community/kb-whisper-tiny-ONNX")
    start = monotonic()
    page.tap("#retryTake")
    page.wait_for_function("!!document.querySelector('#diff').innerText || !document.querySelector('#retryTake').hidden",timeout=425000)
    print("After retry",round(monotonic()-start,1),page.inner_text("#status"),page.inner_text("#heard"),page.inner_text("#diff"))
    assert page.get_attribute("#take","src") == original
    assert page.inner_text("#heard") and page.inner_text("#diff")
    previous = page.inner_text("#diff")
    record()
    assert previous == page.inner_text("#diff")
    page.wait_for_function("document.querySelector('#status').textContent === 'Machine transcript'",timeout=100000)
    assert page.get_attribute("#take","src") != original
    assert page.inner_text("#expected") == samples[0][0]
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    print("Second take:",page.inner_text("#heard"),page.inner_text("#diff"),"errors",errors,"non-GET",outbound)
    assert not errors and not outbound
    browser.close()
