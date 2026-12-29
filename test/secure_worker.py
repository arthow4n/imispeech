"""Online HTTPS integration test of the built Worker. Node 24+, Chromium on Linux.

Downloads real inference dependencies. No network mocking, visitor login,
credential injection or modification of the system's trust settings. Only the
optional --archive flag requests the two approved public-domain readings.
"""
from argparse import ArgumentParser
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

from browser import ROOT, microphone, first_use, archive_test, play, capture, result


def certificates(folder):
    def run(*cmd):
        subprocess.run(cmd,cwd=folder,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)

    db = folder/'.pki/nssdb'
    db.mkdir(parents=True)
    run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout','root.key',
        '-out','root.pem','-subj','/CN=ImiSpeech temporary test root','-addext',
        'basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign')
    run('openssl','req','-new','-newkey','rsa:2048','-nodes','-keyout','local.key',
        '-out','local.csr','-subj','/CN=localhost')
    (folder/'ext').write_text('''subjectAltName=IP:127.0.0.1,DNS:localhost
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
''')
    run('openssl','x509','-req','-in','local.csr','-CA','root.pem','-CAkey','root.key',
        '-CAcreateserial','-out','local.pem','-days','1','-extfile','ext')
    run('certutil','-d','sql:'+str(db),'-N','--empty-password')
    run('certutil','-d','sql:'+str(db),'-A','-n','test-root','-t','C,,','-i','root.pem')
    if os.getenv('TEST_NETWORK_CA'):
        run('certutil','-d','sql:'+str(db),'-A','-n','test-network','-t','C,,','-i',os.environ['TEST_NETWORK_CA'])


@contextmanager
def worker(folder):
    certificates(folder)
    cmd = ['node','--use-env-proxy','--use-system-ca','hosting/dev.mjs',
           '--host','127.0.0.1','--port','0','--test-tls',str(folder)]
    process = subprocess.Popen(cmd,cwd=ROOT,stdout=subprocess.PIPE,text=True)
    try:
        ready = process.stdout.readline()
        assert ready.startswith('Serving the ImiSpeech Worker on port '),ready
        yield 'https://127.0.0.1:'+str(int(ready.split()[-1]))
    finally:
        process.terminate()
        process.wait(timeout=10)


def local_reading(page,folder,path):
    """Check local recognition of the exact edition and a safe unmatched file."""
    raw = path.read_bytes()
    edition = json.loads((ROOT/'dist/public/readings.json').read_text())['03']
    assert hashlib.sha256(raw).hexdigest() == edition['hash'], 'Use the reviewed 64 kbps Morbror Ruben recording.'

    def use_file(mp3):
        page.tap('#add')
        page.set_input_files('#file',str(mp3))
        page.wait_for_selector('#importer',state='hidden',timeout=125000)
        page.wait_for_selector('#listen:enabled')

    use_file(path)
    assert page.inner_text('#position') == '1 / '+str(len(edition['clips']))
    assert 'Book text' in page.inner_text('#refStatus')
    assert page.inner_text('#expected') == edition['clips'][0]['text']
    assert play(page,'#context') > play(page,'#listen') + 3

    # Change just the capitalization of the chapter title in the ID3 header.
    # File size, audio and all byte positions are identical. The original
    # transcript still cannot be assumed for a file with a different hash.
    assert raw.startswith(b'ID3') and b'Ruben' in raw[:100]
    other = folder/'retitled.mp3'
    other.write_bytes(raw.replace(b'Ruben',b'RUBEN',1))
    use_file(other)
    chosen,count = map(int,page.inner_text('#position').split('/'))
    assert 1 < chosen < count and count > 200
    play(page,'#listen')
    page.wait_for_selector('#expected:not(.pending):not(.error)',timeout=180000)
    assert page.inner_text('#refStatus') == 'Machine transcript'
    assert 'Ruben' in page.inner_text('#expected')
    print('Reviewed local edition, same-size mismatch and automatic long recording cuts passed.')


def exercise(folder,origin,driver,archive,reading):
    wav = microphone(ROOT/'dist/public',folder,'sv')
    opts = {}
    if archive and os.getenv('HTTPS_PROXY'):
        opts['proxy'] = {'server':os.environ['HTTPS_PROXY'],'bypass':'127.0.0.1,localhost'}
    browser = driver.chromium.launch(executable_path=shutil.which('chromium'),
        env={**os.environ,'HOME':str(folder)},args=['--use-fake-device-for-media-stream',
        '--use-file-for-fake-audio-capture='+str(wav)],**opts)
    try:
        context = browser.new_context(**driver.devices['Pixel 9'],service_workers='block')
        context.grant_permissions(['microphone','clipboard-read','clipboard-write'],origin=origin)
        page = context.new_page()
        page.set_default_timeout(35000)
        page.set_viewport_size({'width':360,'height':732})
        errors,requests,engine = [],[],set()
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.on('request',lambda req:requests.append((req.method,req.url)))
        def check_asset(response):
            if response.url.startswith(origin+'/engine/') and response.status==200:
                engine.add(urlparse(response.url).path)
        page.on('response',check_asset)
        page.goto(origin)
        assert page.evaluate('window.isSecureContext && location.protocol==="https:"')
        page.wait_for_selector('#listen:enabled')
        assert not any(url.startswith(origin+'/engine/') for _,url in requests)
        first_use(page,context,origin,None)
        if archive:
            archive_test(page,context,origin,None)
        if reading:
            local_reading(page,folder,reading)
        # Load the page while online, then drop the connection. Verify that
        # this browser can reuse speech dependencies and forget all recordings.
        page.reload()
        page.wait_for_selector('#listen:enabled')
        page.wait_for_load_state('networkidle')
        assert not page.is_visible('#mine') and not page.is_visible('#heard')
        context.set_offline(True)
        try:
            play(page,'#listen')
            capture(page)
            result(page)
            assert not page.locator('#heard mark,#expected mark').count()
        finally:
            context.set_offline(False)
        print('Reopened online, recordings cleared, then cached recognition passed offline.')
        for method,url in requests:
            assert method=='GET',method
            if url.startswith(origin+'/') or urlparse(url).scheme in ('blob','data'):
                continue
            host = urlparse(url).hostname
            assert archive and (host=='archive.org' or host.endswith('.archive.org')),host
        assert not errors,errors
        assert len(engine)>=10 and any(name.endswith('decoder_model_merged_fp16.onnx') for name in engine),engine
        print('Passed HTTPS Worker checks with a fresh profile and',len(engine),'speech assets.')
    finally:
        browser.close()


if __name__=='__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--archive',action='store_true')
    parser.add_argument('--reading',type=Path,help='Local reviewed 03.mp3 for full-file import tests')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as name:
        folder = Path(name)
        with worker(folder) as origin,sync_playwright() as driver:
            exercise(folder,origin,driver,args.archive,args.reading)
