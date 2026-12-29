"""Prepare a small Swedish listening library outside Git. Python 3.10+ and FFmpeg.

The input archives contain speech, not commercial podcast audio. Never extract
paths from an archive. Check the exact reviewed data before selecting any WAVs.
"""
from argparse import ArgumentParser
from array import array
import csv
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import urllib.request
import wave
import zipfile
from xml.etree import ElementTree as ET

RATE = 16000
MB = 1024 * 1024
NST = 'https://www.nb.no/sbfil/talegjenkjenning/16kHz_2020/se_2020/'
RIX = ('https://huggingface.co/datasets/KBLab/rixvox/resolve/'
       '9b2b6066ee184faf436363ff0823f2e465ccfb31/data/dev/dev_0.tar.gz')
# Positions in pinned archives avoid shipping any audio or personal metadata.
COLLECTIONS = [
    ('everyday', 'Everyday Swedish', [803,360,2055,259,986,1372,2255,361]),
    ('opinions', 'Sharing an opinion', [1479,233,2228,423,1932,2314,1908,942]),
    ('stories', 'Telling a story', [1272,204,116,937,2219,2202,653,2054]),
    ('expressions', 'Turns of phrase', [105,154,494,1875,2293,686,108,807]),
]


def source(folder, name, url, prefix, digest, download):
    file = folder / name
    if not file.exists() and download:
        print('Getting', name, flush=True)
        temp = file.with_suffix('.partial')
        with temp.open('wb') as out:
            # Request only the needed prefix of the large speech archive.
            limit = prefix or 25 * MB
            for start in range(0,limit,16 * MB):
                end = min(start + 16 * MB, limit) - 1
                headers = {'Range':f'bytes={start}-{end}'} if prefix else {}
                with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=120) as res:
                    if prefix and (res.status != 206 or not res.headers.get('Content-Range','').startswith(f'bytes {start}-{end}/')):
                        raise ValueError('Source did not return the requested range')
                    out.write(res.read(end - start + 1 if prefix else limit))
                if not prefix:
                    break
        if checksum(temp) != digest:
            raise ValueError('Source has changed. Review it before using these selections.')
        temp.replace(file)
    if not file.is_file():
        raise FileNotFoundError('Supply the source files or use --download.')
    if checksum(file) != digest:
        raise ValueError('Unexpected source checksum for ' + name)
    return file


def checksum(path):
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda:handle.read(MB), b''):
            digest.update(block)
    return digest.hexdigest()


def recordings(path, indices):
    selected = {}
    with tarfile.open(path, mode='r|gz') as tar:
        for index, entry in enumerate(tar):
            if index not in indices:
                continue
            if not entry.isfile() or not entry.name.endswith('.wav') or entry.size > 2*MB:
                raise ValueError('Unexpected recording')
            with wave.open(io.BytesIO(tar.extractfile(entry).read())) as audio:
                if audio.getparams()[:3] != (1,2,RATE):
                    raise ValueError('Expected mono PCM at 16 kHz')
                pcm = array('h', audio.readframes(-1))
                if sys.byteorder == 'big':
                    pcm.byteswap()
                selected[index] = (Path(entry.name).name, pcm)
            if len(selected) == len(indices):
                return selected
    raise ValueError('Missing selected recordings')


def transcripts(path, names):
    scripts = {}
    with zipfile.ZipFile(path) as archive, archive.open('NST_se.csv') as data:
        for row in csv.DictReader(io.TextIOWrapper(data,encoding='utf-8')):
            key = row['filename_channel_1']
            if key in names:
                scripts[key] = row['text']
    if set(scripts) != names:
        raise ValueError('Missing reference scripts')
    return scripts


def trim(pcm):
    # Retain room on both sides. Use short RMS frames instead of individual peaks.
    size = RATE // 50
    levels = [sum(x*x for x in pcm[i:i+size]) ** .5 / size ** .5
              for i in range(0,len(pcm)-size+1,size)]
    ordered = sorted(levels)
    threshold = max(7,2*ordered[len(levels)//10],ordered[len(levels)*9//10]*.07)
    active = [i for i,level in enumerate(levels) if level > threshold]
    return pcm[max(0,active[0]-9)*size:(active[-1]+12)*size]


def processed(pcm):
    # Remove low mic rumble and keep a consistent, unclipped peak. No time warp.
    if sys.byteorder == 'big':
        pcm.byteswap()
    result = subprocess.run(['ffmpeg','-v','error','-f','s16le','-ar',str(RATE),'-ac','1',
        '-i','pipe:0','-af','highpass=f=90','-f','s16le','pipe:1'],
        input=pcm.tobytes(),capture_output=True,check=True)
    samples = array('h',result.stdout)
    if sys.byteorder == 'big':
        samples.byteswap()
    peak = max(abs(v) for v in samples)
    if not peak or not RATE <= len(samples) <= 10*RATE:
        raise ValueError('Unexpected clip length or level')
    values = array('h',(round(x * 28000/peak * min(1,i/220,(len(samples)-i-1)/220))
                        for i,x in enumerate(samples)))
    if sys.byteorder == 'big':
        values.byteswap()
    return values.tobytes()


def stamp(seconds):
    ms = round(seconds*1000)
    return f'00:{ms//60000:02d}:{ms//1000%60:02d}.{ms%1000:03d}'


def collection(folder, key, title, source_name, phrases):
    pcm = bytearray()
    cues = ['WEBVTT']
    clips = []
    for text, samples in phrases:
        start = len(pcm)/(RATE*2)
        pcm.extend(processed(samples))
        end = len(pcm)/(RATE*2)
        clips.append({'start':start, 'end':end, 'text':text})
        cues.append(f'{stamp(start)} --> {stamp(end)}\n{text}')
        pcm.extend(bytes(round(.68*RATE)*2))
    name = key+'.mp3'
    subprocess.run(['ffmpeg','-y','-v','error','-f','s16le','-ar',str(RATE),'-ac','1',
        '-i','pipe:0','-c:a','libmp3lame','-b:a','64k','-map_metadata','-1',str(folder/name)],
        input=pcm, check=True)
    (folder/(key+'.vtt')).write_text('\n\n'.join(cues)+'\n',encoding='utf-8')
    return {'id':key,'title':title,'credit':source_name,'url':'voices/'+name,'clips':clips}


def write_feed(folder, packs):
    ns = 'https://podcastindex.org/namespace/1.0'
    ET.register_namespace('podcast',ns)
    channel = ET.Element('channel')
    ET.SubElement(channel,'title').text = 'ImiSpeech · Swedish voices'
    ET.SubElement(channel,'link').text = '../'
    ET.SubElement(channel,'description').text = 'Short selections of recorded Swedish speech.'
    ET.SubElement(channel,'language').text = 'sv-SE'
    for pack in packs:
        name = pack['id']+'.mp3'
        item = ET.SubElement(channel,'item')
        ET.SubElement(item,'title').text = pack['title']
        ET.SubElement(item,'guid',isPermaLink='false').text = 'imispeech-sv-'+pack['id']
        ET.SubElement(item,'description').text = ('NST Swedish ASR Database, National Library of Norway, CC0.'
            if pack['credit']=='nst' else 'Edited excerpts from KBLab RixVox, CC BY 4.0. Källa: Sveriges riksdag.')
        ET.SubElement(item,'enclosure',url=name,length=str((folder/name).stat().st_size),type='audio/mpeg')
        ET.SubElement(item,'{'+ns+'}transcript',url=pack['id']+'.vtt',type='text/vtt',language='sv')
    rss = ET.Element('rss',version='2.0')
    rss.append(channel)
    ET.ElementTree(rss).write(folder/'swedish.rss',encoding='utf-8',xml_declaration=True)


def prepare(args):
    folder = Path('dist/voices')
    folder.mkdir(parents=True,exist_ok=True)
    args.cache.mkdir(parents=True,exist_ok=True)
    meta = source(args.cache,'meta.zip',NST+'metadata_se_csv.zip',0,
                  '94993f25e3cc9415a465dbdb1529a300aca3dc24e0a29cdfb112d153be06f1bc',args.download)
    audio = source(args.cache,'nst.gz',NST+'lydfiler_16_1.tar.gz',288*MB,
                   'c1950c26b49166a3167fb83f7e7305fdcdaf67e75d186ae3abdd7db481562d0e',args.download)
    samples = recordings(audio,{index for _,_,indices in COLLECTIONS for index in indices})
    scripts = transcripts(meta,{name for name,_ in samples.values()})
    packs = []
    for key,title,indices in COLLECTIONS:
        phrases = [(scripts[samples[i][0]],trim(samples[i][1])) for i in indices]
        packs.append(collection(folder,key,title,'nst',phrases))
    if args.debates:
        # Optional independently checked captions and source boundaries stay with
        # the private edition. Never copy parliamentary or personal audio to GitHub.
        ranges = json.loads(args.debates.read_text(encoding='utf-8'))
        path = source(args.cache,'rix.full',RIX,36*MB,
                      '3c8591beef10361150af5b791c29060896926e129980ad1b06002782b50e58df',args.download)
        debate = recordings(path,{item[0] for item in ranges})
        phrases = []
        for index,start,end,text in ranges:
            if index not in (20,22,24,49) or not 0 <= start < end <= 30:
                raise ValueError('Unexpected source segment')
            data = debate[index][1][round(start*RATE):round(end*RATE)]
            pad = array('h',[0])*round(RATE*.15)
            phrases.append((text,pad + data + pad))
        pack = collection(folder,'debate','In the chamber','rixvox',phrases)
        for clip,(index,start,end,_) in zip(pack['clips'],ranges):
            clip['origin'] = [debate[index][0],start,end]
        packs.append(pack)
    write_feed(folder,packs)
    (folder/'library.json').write_text(json.dumps(packs,ensure_ascii=False),encoding='utf-8')
    print('Prepared',sum(len(p['clips']) for p in packs),'phrases in',len(packs),'collections.')


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=Path('dist/sources'))
    parser.add_argument('--download',action='store_true',help='Request pinned public speech data')
    parser.add_argument('--debates',type=Path,help='Optional checked CC BY excerpt selections')
    prepare(parser.parse_args())
