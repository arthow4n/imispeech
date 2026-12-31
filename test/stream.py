"""Replay a licensed fixture through a virtual MediaStream in another browser.

Use a prepared build, SPEECH_CACHE and Playwright's installed WebKit or Firefox.
The source is a local Web Audio destination. No microphone permission is
requested here. test/browser.py separately exercises getUserMedia in Chromium.
"""
from argparse import ArgumentParser
from functools import partial
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import tempfile
from threading import Thread
from playwright.sync_api import sync_playwright
from browser import Assets, assets, check_layout, dock, link, choose, play, result, screenshot


def insert_stream(page):
    # Supply only the prepared CC0 sample. The app still builds its own
    # recorder, detects the end of speech, decodes and runs recognition.
    page.evaluate("""async () => {
      const [pack] = await (await fetch('library.json')).json()
      if (pack?.id !== 'everyday') throw Error('Build with --with-voices first')
      const audio = await (await fetch(pack.url)).arrayBuffer()
      const {start,end} = pack.clips[0]
      const capture = async () => {
        const context = new AudioContext()
        await context.resume()
        const destination = context.createMediaStreamDestination()
        const input = context.createBufferSource()
        input.buffer = await context.decodeAudioData(audio.slice(0))
        input.connect(destination)
        window.streamFixture = {context,input,stream:destination.stream}
        input.start(context.currentTime+.5,start,end-start)
        return destination.stream
      }
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:capture})
      if (navigator.mediaDevices.getUserMedia !== capture) throw Error('Test input unavailable')
    }""")


def check(driver,origin,name):
    engine = getattr(driver,name)
    browser = engine.launch(executable_path=os.getenv('TEST_BROWSER_BIN') or None)
    try:
        settings = driver.devices['iPhone 14'] if name=='webkit' else {
            'viewport':{'width':390,'height':844},'has_touch':True}
        context = browser.new_context(**settings)
        page = context.new_page()
        errors,requests = [],[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('request',lambda r:requests.append((r.method,r.url)))
        page.set_default_timeout(35000)
        page.goto(origin)
        page.wait_for_selector('#listen:enabled')
        print(name,browser.version,page.evaluate("window.MediaRecorder ? 'MediaRecorder' : 'AudioWorklet'"))
        page.tap('#save')
        page.tap('#browse')
        page.tap('[data-mode=saved]')
        assert page.locator('#clips button').count()==1
        page.tap('#closeLibrary')
        page.reload()
        page.wait_for_selector('#listen:enabled')
        assert page.get_attribute('#save','aria-pressed')=='true'
        link(page,origin+'/voices/swedish.rss')
        choose(page)
        assert 'Publisher captions' in page.inner_text('#refStatus')
        baseline = dock(page)
        play(page,'#listen')
        page.tap('#listen')
        assert page.inner_text('#listenLabel')=='Resume'
        play(page,'#listen')
        page.wait_for_selector('#record.primary')
        print('Save, reload, RSS, listen and pause passed.')
        insert_stream(page)
        page.tap('#record')
        page.wait_for_selector('#record.listening,#errors:not(:empty)')
        assert not page.inner_text('#errors')
        page.wait_for_selector('#mine,#errors:not(:empty)')
        assert not page.inner_text('#errors')
        assert page.evaluate('streamFixture.stream.getTracks().every(t=>t.readyState==="ended")')
        page.evaluate('streamFixture.context.close()')
        result(page)
        assert not page.locator('#heard mark,#expected mark').count()
        assert dock(page)==baseline
        screenshot(page,name+'-feedback')
        assert play(page,'#mine')>1
        assert play(page,'#pair')>3
        page.tap('#pair')
        check_layout(page)
        assert not errors,errors
        for method,url in requests:
            assert method=='GET' and url.startswith((origin+'/','blob:','data:'))
        print('Virtual stream, automatic feedback and replay passed.')
    finally:
        browser.close()


if __name__=='__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('engine',choices=['webkit','firefox'])
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp,sync_playwright() as driver:
        root = assets(Path(temp),Path('dist/public').resolve(),Path(os.environ['SPEECH_CACHE']).resolve())
        with ThreadingHTTPServer(('127.0.0.1',0),partial(Assets,directory=str(root))) as server:
            server.interrupted = False
            Thread(target=server.serve_forever,daemon=True).start()
            try:
                check(driver,'http://127.0.0.1:'+str(server.server_port),args.engine)
            finally:
                server.shutdown()
