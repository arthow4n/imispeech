"""Exercise the public UI using real Chromium, MediaRecorder, and local inference.

Use SPEECH_CACHE with the pinned files described in AGENTS.md. The server sees
only requests for assets. Microphone WAVs come from speech fixtures, never the
host microphone. --archive is the only mode that requests external audio.
"""
from argparse import ArgumentParser
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from threading import Thread
from time import monotonic
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SV = 'onnx-community/kb-whisper-tiny-ONNX'
EN = 'Xenova/whisper-tiny'


class Assets(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        if getattr(self.server,'block_mic',False):
            self.send_header('Permissions-Policy','microphone=()')
        super().end_headers()

    def do_GET(self):
        if self.path == '/meny':
            # No requests to a broadcaster. Verify the metadata-only UI.
            self.send_response(200)
            self.send_header('Content-Type','text/plain')
            self.send_header('X-Feed-Source','saved')
            self.end_headers()
            self.wfile.write(b"""<rss><channel><item><title>Test episode</title>
              <link>https://www.sverigesradio.se/avsnitt/test</link>
              <enclosure url="https://example.invalid/speech.mp3" type="audio/mpeg"/>
              </item></channel></rss>""")
            return
        if self.server.interrupted and self.path.startswith('/engine/'):
            # The worker may cancel sibling requests on the first 503.
            try:
                self.send_response(503)
                self.send_header('Content-Length','0')
                self.end_headers()
            except (ConnectionResetError,BrokenPipeError):
                pass
            return
        return super().do_GET()


def assets(tmp, app, cache):
    root = tmp / 'www'
    shutil.copytree(app,root,ignore=shutil.ignore_patterns('engine'))
    if (app/'engine').exists() and not cache:
        (root/'engine').symlink_to((app/'engine').resolve(),target_is_directory=True)
    else:
        if not cache:
            raise ValueError('Set SPEECH_CACHE or provide a built app with engine/.')
        runtime = cache / 'node_modules/@huggingface/transformers/dist'
        engine = root/'engine'
        engine.mkdir()
        for name in ['transformers.min.js','ort-wasm-simd-threaded.jsep.mjs',
                     'ort-wasm-simd-threaded.jsep.wasm']:
            (engine/name).symlink_to((runtime/name).resolve(strict=True))
        for model in [SV,EN]:
            path = cache/'models'/model
            if not path.is_dir():
                continue
            folder = engine/model/'resolve'
            folder.mkdir(parents=True)
            (folder/'main').symlink_to(path.resolve(),target_is_directory=True)
        # Same switch used by hosting/build.mjs for the private Worker.
        (root/'engine.mjs').write_text('export const localEngine = true\n')
    return root


def microphone(root, tmp, language):
    output = tmp / 'mic.wav'
    if language == 'en':
        source = ['-f','lavfi','-i',"flite=text='The morning train is leaving the station now.':voice=slt"]
        filters = 'apad=pad_dur=2'
    else:
        packs = json.loads((root/'library.json').read_text())
        if packs:
            source = ['-i',str(root/packs[0]['url'])]
            filters = 'atrim=end='+str(packs[0]['clips'][0]['end'])+',apad=pad_dur=2'
        else:
            source = ['-i',str(root/'swedish.wav')]
            filters = 'apad=pad_dur=2'
    subprocess.run(['ffmpeg','-v','error','-y',*source,'-af',filters,'-ar','48000',
                    '-ac','1',str(output)],check=True)
    return output


@contextmanager
def session(root,driver,wav,archive=False,discovery_case=False):
    with ThreadingHTTPServer(('127.0.0.1',0),partial(Assets,directory=str(root))) as server:
        server.interrupted = False
        Thread(target=server.serve_forever,daemon=True).start()
        origin = 'http://127.0.0.1:'+str(server.server_port)
        opts = {}
        if archive and os.getenv('HTTPS_PROXY'):
            opts['proxy'] = {'server':os.environ['HTTPS_PROXY'],'bypass':'127.0.0.1,localhost'}
        browser = driver.chromium.launch(executable_path=shutil.which('chromium'),args=[
            '--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+str(wav)],**opts)
        context = browser.new_context(**driver.devices['Pixel 9'])
        page = context.new_page()
        page.set_viewport_size({'width':360,'height':732})
        page.set_default_timeout(25000)
        failures,requests = [],[]
        page.on('pageerror',lambda error: failures.append(str(error)))
        page.on('request',lambda r: requests.append((r.method,r.url)))
        try:
            page.goto(origin)
            page.wait_for_selector('#listen:enabled')
            yield page,context,origin,server
            assert not failures,failures
            for method,url in requests:
                assert method == 'GET',method
                parsed = urlparse(url)
                assert (parsed.scheme in ('blob','data') or url.startswith(origin+'/')
                        or (discovery_case and parsed.hostname=='show.invalid' and parsed.path in ['/','/talk/2/','/show.rss'])
                        or (archive and (parsed.hostname == 'archive.org' or
                            parsed.hostname.endswith('.archive.org')))),parsed.hostname
        finally:
            browser.close()
            server.shutdown()


def play(page,selector):
    page.tap(selector)
    page.wait_for_function('!document.querySelector("#player").paused && document.querySelector("#player").currentTime>.1')
    return page.locator('#player').evaluate('audio=>audio.duration')


def capture(page):
    page.tap('#record')
    page.wait_for_selector('#record.listening')
    page.wait_for_selector('#record:not(.listening):enabled')
    page.wait_for_selector('#mine')


def result(page):
    start = monotonic()
    page.wait_for_function('''() => {
      const node = id => document.getElementById(id)
      return !node('retryTake').hidden || !node('retryRef').hidden ||
        (!node('observation').hidden && !node('activity').textContent &&
         node('voiceTitle').textContent === 'Your take')
    }''',timeout=270000)
    assert page.is_visible('#observation'),(page.inner_text('#expected'),page.inner_text('#errors'))
    assert page.inner_text('#heard').strip()
    print('Feedback after capture',round(monotonic()-start,2),'s',page.inner_text('#refStatus'),
          page.inner_text('#observation'),flush=True)


def screenshot(page,name):
    """Optional local evidence. Only call on the test speech profiles."""
    folder = os.getenv('SCREEN_DIR')
    if folder:
        output = Path(folder)
        output.mkdir(parents=True,exist_ok=True)
        page.screenshot(path=str(output/(name+'.png')),scale='css',animations='disabled')


def dock(page):
    # A tall enough target can still be clipped or hidden under another
    # control. Test the rendered bounds and hit-test its center.
    targets = page.evaluate("""() => {
      const output = {}
      for (const id of ['previous','listen','record','following','mine','pair','browse','add']) {
        const el = document.getElementById(id)
        if (!el.getClientRects().length) continue
        const {left,top,right,bottom,width,height} = el.getBoundingClientRect()
        const x = left+width/2, y = top+height/2
        if (left<0 || top<0 || right>innerWidth+.5 || bottom>innerHeight+.5 ||
            width<47.95 || height<47.95 || !el.contains(document.elementFromPoint(x,y)))
          throw Error(id+' is out of reach at '+innerWidth+'x'+innerHeight+' '+[left,top,width,height])
        output[id] = [Math.round(x),Math.round(y)]
      }
      if (document.documentElement.scrollWidth>innerWidth || document.documentElement.scrollHeight>innerHeight+1)
        throw Error('Page scrolls at '+innerWidth+'x'+innerHeight)
      return output
    }""")
    assert all(key in targets for key in ('listen','record','browse','add')),targets
    return {key:pos for key,pos in targets.items() if key not in ('mine','pair')}


def check_layout(page,expected=None,name=None):
    name = name or ('result' if expected else 'start')
    profiles = [(320,568),(360,640),(390,844),(412,915),(740,360),(1024,768),(360,732)]
    positions = {}
    for width,height in profiles:
        page.set_viewport_size({'width':width,'height':height})
        positions[width,height] = dock(page)
        if expected:
            assert positions[width,height]==expected[width,height],(width,height,positions[width,height],expected[width,height])
        if width in (320,390,740):
            screenshot(page,name+'-'+str(width))
    # Exercise the safe area variables used by CSS without claiming physical
    # screen cutouts or system text settings in this emulated browser.
    override = page.add_style_tag(content=':root{--top:28px;--bottom:34px;font-size:20px}')
    try:
        dock(page)
        assert page.locator('#add').evaluate('el=>el.getBoundingClientRect().bottom <= innerHeight-34')
        assert page.locator('#save').evaluate('el=>el.getBoundingClientRect().top >= 28')
        screenshot(page,'large-text-'+name)
    finally:
        override.evaluate('node=>node.remove()')
    return positions


def link(page,url):
    page.tap('#add')
    if page.url.startswith('https://'):
        page.evaluate('text=>navigator.clipboard.writeText(text)',url)
        page.focus('#url')
        page.keyboard.press('Control+v')
        assert page.input_value('#url') == url
    else:
        page.fill('#url',url)
    page.tap('#download')
    page.wait_for_selector('.episode, #importer[data-step=error]',timeout=60000)
    assert page.is_visible('.episode'),page.inner_text('#progress')


def choose(page,index=0):
    page.locator('.episode').nth(index).tap()
    page.wait_for_selector('#importer:not([open]), #importer[data-step=error]',state='attached',timeout=125000)
    assert not page.is_visible('#importer'),page.inner_text('#progress')
    page.wait_for_selector('#listen:enabled')


def first_use(page,ctx,origin,server):
    assert page.inner_text('#expected')
    original = page.inner_text('#expected')
    positions = check_layout(page)
    initial = dock(page)
    assert page.is_visible('#listen.primary') and not page.is_visible('#record.primary')
    page.tap('#reveal')
    assert page.is_visible('#show')
    page.tap('#show')
    page.tap('#save')
    page.tap('#browse')
    screenshot(page,'library')
    page.tap('[data-mode=saved]')
    assert original in page.inner_text('#clips')
    page.tap('#closeLibrary')
    page.reload()
    page.wait_for_selector('#listen:enabled')
    assert page.get_attribute('#save','aria-pressed') == 'true'
    ctx.grant_permissions(['microphone'],origin=origin)
    reference = play(page,'#listen')
    assert page.inner_text('#listenLabel') == 'Pause'
    page.tap('#listen')
    assert page.inner_text('#listenLabel') == 'Resume'
    assert page.locator('#player').evaluate('a=>a.paused')
    play(page,'#listen')
    page.tap('#speed')
    assert page.locator('#player').evaluate('a=>a.playbackRate') == .8
    screenshot(page,'listen')
    page.wait_for_selector('#record.primary')
    assert page.inner_text('#cue') == 'Your turn'
    assert dock(page)==initial
    screenshot(page,'your-turn')
    page.tap('#record')
    page.wait_for_selector('#record.listening')
    page.wait_for_function('parseFloat(document.getElementById("elapsed").textContent) > 0.4')
    assert page.inner_text('#recordLabel') == 'Stop'
    assert page.is_disabled('#listen') and page.is_disabled('#browse')
    assert dock(page)==initial
    screenshot(page,'record')
    page.wait_for_selector('#mine')
    assert dock(page)==initial
    screenshot(page,'processing')
    result(page)
    assert not page.locator('#expected mark,#heard mark').count(),page.inner_text('#heard')
    assert 'shorter' not in page.inner_text('#timing')
    check_layout(page,positions)
    screenshot(page,'feedback')
    mine = play(page,'#mine')
    both = play(page,'#pair')
    assert abs(both-reference-mine-.32) < .01
    page.wait_for_function('document.querySelector("#pair").textContent.includes("Your take")')
    page.tap('#record')
    page.wait_for_selector('#record.listening')
    assert page.is_visible('#heard') and page.inner_text('#expected') == original
    assert page.inner_text('#voiceTitle') == 'Last result'
    assert dock(page) == initial
    screenshot(page,'try-again')
    page.wait_for_function('parseFloat(document.getElementById("elapsed").textContent) >= 2')
    page.tap('#record')
    page.wait_for_selector('#record:not(.listening):enabled')
    result(page)
    if page.is_visible('#following'):
        play(page,'#following')
        capture(page)
        result(page)
        assert page.locator('#expected mark').count() and page.locator('#heard mark').count()
        assert dock(page) == initial
        assert page.is_visible('#pair.primary')
        screenshot(page,'different-words')
        play(page,'#pair')
        page.tap('#pair')
        assert page.is_visible('#record.primary')
        play(page,'#previous')
        assert page.is_visible('#mine') and page.inner_text('#expected') == original
    link(page,origin+'/practice.rss')
    assert 'Synthetic' in page.inner_text('#episodes')
    choose(page)
    assert page.inner_text('#position').endswith('/ 2')
    play(page,'#listen')
    page.wait_for_selector('#expected:not(.pending):not(.error)',timeout=150000)
    assert 'Machine' in page.inner_text('#refStatus')
    capture(page)
    result(page)
    if page.is_visible('#following'):
        # A neighboring untimed phrase is transcribed during idle time.
        page.wait_for_function('''() => document.querySelectorAll('#clips button')[1]
          ?.textContent.includes('Machine transcript')''',timeout=90000)
        page.tap('#following')
        page.wait_for_selector('#expected:not(.pending):not(.error)',timeout=150000)
    if page.get_attribute('#feed','hidden') is None:
        link(page,origin+'/voices/swedish.rss')
        screenshot(page,'episodes')
        assert page.locator('.episode').count() >= 4
        choose(page)
        assert page.inner_text('#position').endswith('/ 8')
        assert original == page.inner_text('#expected')
        assert 'clips ready' in page.inner_text('#cue')
        screenshot(page,'imported')
        capture(page)
        result(page)
        assert not page.locator('#heard mark').count()
    print('First use, word highlights, replay, repeat, bookmarking and RSS passed.',flush=True)


def recovery(page,ctx,origin,server):
    link(page,'https://www.sverigesradio.se/poddar/meny')
    assert 'Sveriges Radio' in page.inner_text('#progress')
    assert not page.locator('#episodes button').count()
    assert page.get_attribute('a.episode','href') == 'https://www.sverigesradio.se/avsnitt/test'
    page.set_input_files('#file',{'name':'empty.wav','mimeType':'audio/wav','buffer':b''})
    page.wait_for_selector('#importer[data-step=error]')
    assert 'empty' in page.inner_text('#progress')
    page.tap('#importer [data-close]')
    ctx.grant_permissions([],origin=origin)
    page.tap('#record')
    page.wait_for_selector('#errors')
    assert 'blocked' in page.inner_text('#errors')
    screenshot(page,'blocked')
    ctx.grant_permissions(['microphone'],origin=origin)
    server.interrupted = True
    capture(page)
    page.wait_for_selector('#retryTake')
    assert 'download failed' in page.inner_text('#errors')
    screenshot(page,'outage')
    # Compare bytes in-browser. Do not persist a recording, trace, or screenshot.
    def replay_hash():
        play(page,'#mine')
        return page.locator('#player').evaluate("""async a=>Array.from(new Uint8Array(
          await crypto.subtle.digest('SHA-256',await (await fetch(a.src)).arrayBuffer())))""")
    before = replay_hash()
    page.tap('#mine')
    server.interrupted = False
    page.tap('#retryTake')
    result(page)
    assert replay_hash() == before
    page.tap('#add')
    screenshot(page,'add')
    page.set_input_files('#file',str(ROOT/'app/everyday.wav'))
    page.wait_for_selector('#importer',state='hidden')
    page.wait_for_selector('#expected:not(.pending):not(.error)',timeout=140000)
    assert page.inner_text('#position').endswith('/ 2')
    play(page,'#context')
    print('Metadata-only access, empty file, mic denial, model outage, same-take retry and local file passed.',flush=True)


def touch(page,ctx,origin,server):
    original = page.inner_text('#expected')
    positions = dock(page)
    full = page.viewport_size

    def focus_field(selector):
        # Simulate the shorter content viewport above a mobile keyboard.
        # A large outline alone does not make its padding accept a tap.
        page.set_viewport_size({'width':360,'height':356})
        field = page.locator(selector)
        box = field.bounding_box()
        assert box['height'] >= 48 and 0 <= box['y'] <= 356-box['height']
        page.touchscreen.tap(box['x']+box['width']/2,box['y']+5)
        assert field.evaluate('el=>el===document.activeElement')

    page.tap('#source')
    assert page.is_visible('#credits') and 'sv-SE' in page.inner_text('#details')
    page.tap('#credits [data-close]')
    page.tap('#browse')
    focus_field('#query')
    page.fill('#query',original)
    assert original in page.inner_text('#clips')
    assert page.locator('#clips button').first.evaluate('''el=>{
        const b = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
    }''')
    page.set_viewport_size(full)
    page.fill('#query','test-speech-with-no-matches')
    assert 'No phrases' in page.inner_text('#clips')
    page.fill('#query','')
    page.tap('#closeLibrary')

    # Hold requests inside the test only. Cancel must work while the browser
    # is waiting on a publisher, before any response has arrived.
    pending = []
    page.route(origin+'/practice.rss',lambda route:pending.append(route))
    page.tap('#add')
    focus_field('#url')
    page.fill('#url',origin+'/practice.rss')
    page.tap('#download')
    page.set_viewport_size(full)
    page.wait_for_selector('#cancel')
    assert page.is_hidden('#linkForm')
    screenshot(page,'import-progress')
    page.tap('#cancel')
    assert page.input_value('#url') == origin+'/practice.rss'
    assert pending
    pending.pop().abort()
    # A transient failure can reuse the original link. Invalid files and
    # restricted publisher links instead offer another source.
    page.unroute(origin+'/practice.rss')
    page.route(origin+'/practice.rss',lambda route:route.fulfill(status=503),times=1)
    page.tap('#download')
    page.wait_for_selector('#retryImport')
    page.tap('#retryImport')
    page.wait_for_selector('.episode')
    page.tap('#another')
    if page.is_visible('#feed'):
        page.tap('#feed')
        page.wait_for_selector('.episode')
        count = page.locator('.episode').count()
        page.route(origin+'/voices/everyday.mp3',lambda route:pending.append(route))
        page.locator('.episode').first.tap()
        page.wait_for_selector('#cancel')
        page.tap('#cancel')
        assert pending and page.locator('.episode').count() == count
        pending.pop().abort()
        page.tap('#another')
        assert page.is_visible('#linkForm')
    with page.expect_file_chooser() as picker:
        page.tap('#fileChoice')
    picker.value.set_files({'name':'empty.wav','mimeType':'audio/wav','buffer':b''})
    page.wait_for_selector('#importer[data-step=error]')
    screenshot(page,'empty-file')
    assert page.is_hidden('#retryImport')
    assert page.is_visible('#fileChoice') and 'empty' in page.inner_text('#progress')
    page.tap('#another')
    assert page.is_visible('#linkForm')
    page.keyboard.press('Escape')
    page.wait_for_selector('#importer',state='hidden')
    assert page.inner_text('#expected') == original and dock(page)==positions

    # Delay delivery of Chromium's real fixture stream to reproduce a permission
    # prompt resolving after the learner has already pressed Cancel.
    ctx.grant_permissions(['microphone'],origin=origin)
    page.evaluate('''() => {
      const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async opts => {
        const stream = window.pendingMic = await open(opts)
        await new Promise(resolve => { window.deliverMic = resolve })
        return stream
      }
    }''')
    page.tap('#record')
    page.wait_for_function('typeof window.deliverMic === "function"')
    assert page.inner_text('#recordLabel') == 'Cancel'
    assert dock(page) == positions and page.is_disabled('#add')
    screenshot(page,'permission')
    page.tap('#record')
    page.evaluate('deliverMic()')
    page.wait_for_function('pendingMic.getTracks().every(track=>track.readyState==="ended")')
    assert page.is_hidden('#mine') and page.is_enabled('#record')
    assert page.inner_text('#expected') == original and dock(page)==positions
    print('Search, attribution, canceled imports, file picker and late mic permission passed.',flush=True)


def interrupted_import(page,ctx,origin,server):
    ctx.grant_permissions(['microphone'],origin=origin)
    server.interrupted = True
    page.tap('#add')
    page.set_input_files('#file',str(ROOT/'app/everyday.wav'))
    page.wait_for_selector('#importer',state='hidden')
    page.wait_for_selector('#retryRef')
    capture(page)
    page.wait_for_selector('#retryTake')
    assert page.is_hidden('#retryRef') and 'failed' in page.inner_text('#errors')
    screenshot(page,'both-unavailable')
    length = play(page,'#mine')
    page.tap('#mine')
    server.interrupted = False
    page.tap('#retryTake')
    result(page)
    assert 'Machine transcript' in page.inner_text('#refStatus')
    assert play(page,'#mine') == length
    print('One retry recovered the reference and existing take after a failed download.',flush=True)


def pcm_fallback(page,ctx,origin,server):
    # Exercise the actual AudioWorklet, mic permission and inference. Only the
    # capability check changes. No audio or recognizer API is stubbed.
    ctx.grant_permissions(['microphone'],origin=origin)
    page.add_init_script("Object.defineProperty(window,'MediaRecorder',{value:undefined})")
    page.reload()
    page.wait_for_selector('#listen:enabled')
    capture(page)
    result(page)
    assert play(page,'#mine') > .5
    assert page.is_visible('#pair')
    print('Web Audio capture without MediaRecorder, replay and recognition passed.',flush=True)


def english(page,ctx,origin,server,wav):
    ctx.grant_permissions(['microphone'],origin=origin)
    page.tap('#add')
    page.tap('#options summary')
    page.fill('#locale','en-US')
    page.set_input_files('#file',str(wav))
    page.wait_for_selector('#importer',state='hidden')
    page.wait_for_selector('#expected:not(.pending):not(.error)',timeout=180000)
    assert 'train' in page.inner_text('#expected').lower()
    play(page,'#listen')
    capture(page)
    result(page)
    assert 'train' in page.inner_text('#heard').lower()
    print('English locale and synthetic speech file passed.',flush=True)


def limitations(page,ctx,origin,server):
    # Browser capabilities only. No transcript or microphone implementation
    # is simulated by page script.
    server.block_mic = True
    page.reload()
    page.wait_for_selector('#listen:enabled')
    assert page.is_disabled('#record') and 'blocks the microphone' in page.inner_text('#errors')
    server.block_mic = False
    page.add_init_script('''
      Object.defineProperty(window,'MediaRecorder',{value:undefined})
      Object.defineProperty(window,'AudioWorkletNode',{value:undefined})
      Object.defineProperty(window,'Worker',{value:undefined})
      Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Disabled','SecurityError')}})
    ''')
    # Use a fresh HTML response so a 304 cannot carry the previous policy.
    page.goto(origin+'/?features=limited')
    page.wait_for_selector('#listen:enabled')
    assert page.is_disabled('#record') and 'cannot record' in page.inner_text('#errors'),page.inner_text('#errors')
    play(page,'#listen')
    page.wait_for_selector('#retryEngine')
    assert 'unavailable' in page.inner_text('#engine')
    page.tap('#save')
    assert 'until reload' in page.inner_text('#saveState')
    page.tap('#browse')
    page.tap('[data-mode=saved]')
    assert page.locator('#clips button').count() == 1
    page.tap('[data-mode=all]')
    for width,height in [(320,568),(700,350),(540,310),(412,915)]:
        page.set_viewport_size({'width':width,'height':height})
        assert page.locator('#sheet').evaluate('el=>el.scrollWidth <= el.clientWidth+1')
        assert page.locator('#library').evaluate('el=>el.scrollHeight <= el.clientHeight+1 || getComputedStyle(el).overflowY==="auto"')
        page.locator('#stories').scroll_into_view_if_needed()
        assert page.locator('#stories').evaluate('''el=>{
          const {x,y,width,height} = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(x+width/2,y+height/2))
        }'''),width
        page.locator('#closeLibrary').scroll_into_view_if_needed()
    page.tap('#closeLibrary')
    for bad,reason in [('https://static-cdn.sr.se/episode.mp3','Sveriges Radio'),
                       ('https://dummy:password@example.invalid/rss','HTTPS')]:
        page.tap('#add')
        page.fill('#url',bad)
        page.tap('#download')
        page.wait_for_selector('#importer[data-step=error]')
        assert reason in page.inner_text('#progress')
        assert page.is_hidden('#retryImport')
        page.tap('#editLink')
        assert page.input_value('#url') == bad
        page.tap('#importer [data-close]')
    print('Microphone policy, missing features, storage denial, small screens and blocked links passed.',flush=True)


def discovery(page,ctx,origin,server):
    # A synthetic publisher only. No changes to app requests, models or results.
    page.route('https://show.invalid/**',lambda route: route.fulfill(
        content_type='application/rss+xml' if route.request.url.endswith('show.rss') else 'text/html',
        headers={'Access-Control-Allow-Origin':'*'},
        body='''<rss><channel>
          <item><title>Sample one</title><link>https://show.invalid/talk/1</link>
            <enclosure url="https://show.invalid/one.wav" type="audio/wav"/></item>
          <item><title>Sample two</title><link>https://show.invalid/talk/2</link>
            <enclosure url="https://show.invalid/two.wav" type="audio/wav"/></item>
        </channel></rss>''' if route.request.url.endswith('show.rss') else '''<!doctype html><head>
            <link rel="alternate" type="application/rss+xml" href="/show.rss">
            <script>throw new Error('Do not run code from a publisher.')</script>
            </head><body><img src="https://images.invalid/pixel"></body>'''))
    link(page,'https://show.invalid/talk/2/?utm_source=test')
    assert page.locator('.episode').count()==1 and 'Sample two' in page.inner_text('#episodes')
    page.tap('#importer [data-close]')
    link(page,'https://show.invalid/')
    assert page.locator('.episode').count()==2
    page.tap('#importer [data-close]')
    print('Advertised RSS and individual episode detection passed with synthetic metadata.',flush=True)


def archive_test(page,ctx,origin,server):
    ctx.grant_permissions(['microphone'],origin=origin)
    for i,source in enumerate(['https://librivox.org/rss/17645',
                               'https://librivox.org/valda-beraettelser-by-selma-lagerloef/']):
        link(page,source)
        assert page.locator('.episode').count()==2
        choose(page,i)
        assert 'Book text' in page.inner_text('#refStatus')
        assert int(page.inner_text('#position').split('/')[1])>=40
        print('Archive',page.inner_text('#title'),page.inner_text('#position'),flush=True)
        assert play(page,'#context') > play(page,'#listen') + 3
        play(page,'#following')
        capture(page)
        result(page)
        assert page.locator('#expected mark').count()
        check_layout(page,name='story-'+str(i))


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--app',type=Path,default=Path(os.environ.get('APP_DIR','app')))
    parser.add_argument('--cases',nargs='+',choices=['first','recovery','english','limitations','discovery','pcm','touch','interruption'],
                        default=['first','recovery','english','limitations','discovery','pcm','touch','interruption'])
    parser.add_argument('--archive',action='store_true',help='Also fetch the two reviewed LibriVox readings')
    args = parser.parse_args()
    cache = os.getenv('SPEECH_CACHE')
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as browser:
        folder = Path(temp)
        root = assets(folder,args.app.resolve(),Path(cache).resolve() if cache else None)
        for case in args.cases+(['archive'] if args.archive else []):
            wav = microphone(root,folder,'en' if case=='english' else 'sv')
            with session(root,browser,wav,case=='archive',case=='discovery') as fixture:
                print(case,'Pixel 9 emulation, fresh profile',flush=True)
                if case=='english':
                    english(*fixture,wav)
                else:
                    {'first':first_use,'recovery':recovery,'archive':archive_test,
                     'limitations':limitations,'discovery':discovery,'pcm':pcm_fallback,'touch':touch,
                     'interruption':interrupted_import}[case](*fixture)
