"""Portable browser integration. Synthetic audio only. Downloads the real speech model."""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

with tempfile.TemporaryDirectory() as folder, sync_playwright() as driver:
    speech = Path(folder) / "episode.wav"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
                    "flite=text='The morning train is leaving the station now.':voice=slt",
                    "-af", "apad=pad_dur=1,aloop=loop=2:size=1000000", "-ar", "48000",
                    str(speech)], check=True)
    browser = driver.chromium.launch(executable_path=shutil.which("chromium"), args=[
        "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        f"--use-file-for-fake-audio-capture={speech}",
    ])
    page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True,
                            has_touch=True)
    page.on("pageerror", lambda error: print("page error",error))
    page.on("requestfailed", lambda req: print(req.url.split('?')[0], req.failure))
    page.set_default_timeout(15000)
    def serve(route):
        path = route.request.url.split('/')[-1] or 'index.html'
        if path == 'meny':
            return route.fulfill(body="""<rss><channel><item><title>Test speech</title>
              <pubDate>Fri, 01 May 2026 12:00:00 GMT</pubDate>
              <enclosure url="https://example.test/speech.wav"/></item></channel></rss>""")
        route.fulfill(path=Path('app') / path)
    page.route("http://localhost/**", serve)
    page.route("https://example.test/speech.wav", lambda r: r.fulfill(
        path=speech, headers={"Access-Control-Allow-Origin":"*"}))
    if os.getenv('SPEECH_CACHE'):
        root = Path(os.environ['SPEECH_CACHE'])
        page.route("https://cdn.jsdelivr.net/**", lambda r: r.fulfill(
            path=root / 'node_modules/@huggingface/transformers/dist' / r.request.url.split('/')[-1],
            headers={"Access-Control-Allow-Origin":"*"}))
        page.route("https://huggingface.co/**", lambda r: r.fulfill(
            path=root / 'models/Xenova/whisper-tiny' / r.request.url.split('/main/')[-1],
            headers={"Access-Control-Allow-Origin":"*"}))
    page.goto("http://localhost/")
    page.fill("#locale","en-US")
    page.fill("#url","https://www.sverigesradio.se/poddar/meny")
    page.tap("#download")
    page.locator("#episodes button").first.tap()
    page.tap('#picker summary')
    page.wait_for_selector("#clips button")
    print(page.locator("#clips button").all_text_contents(),flush=True)
    page.locator("#clips button").first.tap()
    page.wait_for_function("document.querySelector('#reference').currentTime > 0.1")
    page.locator('#record').scroll_into_view_if_needed()
    page.tap('#record')
    page.get_by_text("Stop recording").wait_for()
    page.wait_for_timeout(3400)
    page.locator('#record').scroll_into_view_if_needed()
    page.tap('#record')
    page.wait_for_selector("#take")
    page.locator("#take").evaluate("audio => audio.play()")
    page.wait_for_function("document.querySelector('#take').currentTime > 0.1")
    page.wait_for_function("!!(document.querySelector('tbody').children.length || document.querySelector('button[id^=retry]:not([hidden])'))", timeout=230000)
    print(page.locator('main').inner_text()[-1000:])
    assert page.locator('tbody tr').count() and page.inner_text('#diff')
    for width in [390,320,1024]:
        page.set_viewport_size({"width": width, "height":844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    original = page.inner_text('#diff')
    page.tap('#record')
    assert page.inner_text('#diff') == original
    page.wait_for_timeout(1200)
    page.tap('#record')
    page.wait_for_function("document.querySelector('#status').textContent === 'Machine transcript'",timeout=90000)
    assert page.inner_text('#selected').startswith('Reference')
    page.tap('#starter')
    page.wait_for_function("document.querySelector('#expected').textContent === 'Vi ses i morgon.'")
    assert page.input_value('#locale') == 'sv-SE'
    page.locator('#reference').evaluate('a => a.play()')
    page.wait_for_function("document.querySelector('#reference').currentTime > 0.1")
    browser.close()
