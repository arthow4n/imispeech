"""Exercise the app with real HTTP, an empty profile and no browser routing.
APP_DIR must contain the UI files and engine/ with same-origin runtime and model assets.
"""
import os
import shutil
import subprocess
import tempfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from time import monotonic
from playwright.sync_api import sync_playwright

root = Path(os.environ["APP_DIR"]).absolute()
assert (root / 'engine/transformers.min.js').is_file()
class Assets(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/practice.rss':
            # Use the portable feed with a relative enclosure on this ephemeral origin.
            content = Path('app/practice.rss').read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'application/rss+xml')
            self.end_headers()
            self.wfile.write(content)
        else:
            super().do_GET()

with ThreadingHTTPServer(('127.0.0.1',0),partial(Assets,directory=str(root))) as server, \
        tempfile.TemporaryDirectory() as folder, sync_playwright() as driver:
    Thread(target=server.serve_forever,daemon=True).start()
    origin = f'http://127.0.0.1:{server.server_port}'
    wav = Path(folder) / 'input.wav'
    subprocess.run(['ffmpeg','-loglevel','error','-i',str(root / 'swedish.wav'),
                    '-af','apad=pad_dur=2','-ar','48000','-ac','1',str(wav)],check=True)
    browser = driver.chromium.launch(executable_path=shutil.which('chromium'),args=[
        '--use-fake-device-for-media-stream',f'--use-file-for-fake-audio-capture={wav}'])
    context = browser.new_context(**driver.devices['Pixel 9'])
    context.grant_permissions(['microphone'], origin=origin)
    page = context.new_page()
    page.set_default_timeout(20000)
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('requestfailed',lambda r:print('Failed',r.url[:85],r.failure))
    page.goto(origin)
    page.tap('#authentic')
    page.wait_for_function("document.querySelector('#reference').currentTime > .2")
    def speak():
        page.tap('#record')
        page.get_by_text('Stop recording').wait_for()
        page.wait_for_timeout(5950)
        page.tap('#record')
        begin=monotonic()
        page.wait_for_selector('#take')
        page.locator('#take').evaluate('a => a.play()')
        page.wait_for_function("document.querySelector('#take').currentTime > .1")
        page.wait_for_function("""!!document.querySelector('#diff').innerText ||
          !document.querySelector('#retryTake').hidden || !document.querySelector('#retryRef').hidden""", timeout=425000)
        print('Time',round(monotonic()-begin,1),page.inner_text('#refStatus'),page.inner_text('#expected'),
              page.inner_text('#status'),page.inner_text('#heard'),page.inner_text('#diff'))
        assert page.inner_text('#diff') and not errors
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    speak()
    page.fill('#url',origin+'/practice.rss')
    page.tap('#download')
    page.locator('#episodes button').first.tap()
    page.wait_for_function("document.querySelectorAll('#clips button').length === 2")
    page.locator('#reference').evaluate('a => a.play()')
    page.wait_for_function("document.querySelector('#reference').currentTime > .1")
    speak()
    browser.close()
    server.shutdown()
