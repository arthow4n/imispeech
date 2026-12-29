import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {book,chapters,readingLink,possibleReading} from '../app/book.mjs'
import {bookText,sentenceIndex,packetRange} from '../tools/readings.mjs'
import {prepareClips,startingClip} from '../app/import.mjs'

const ruben = 'valdaberattelser_03_lagerlof_64kb.mp3'
const data = {metadata:{identifier:book.item,date:'2023-04-09'},
  files:[{name:ruben,sha1:'eddcc940e0872db856f985f0723662c1630889d7',size:'10693290'},
    {name:'other.mp3',sha1:'abc',size:'100'}]}

test('the local reading candidate does not contain a remote URL or a transcript', () => {
  assert.deepEqual(possibleReading(10693290),{chapter:'03',title:'Morbror Ruben'})
  assert.equal(possibleReading(10693291),null)
})

test('long recordings can start beyond the credits without deleting or reordering anything', () => {
  const cuts = [[2,5],[6,9],[10,17],[17,20],[21,24],[25,31]].map(([start,end])=>({start,end,rank:3}))
  assert.equal(startingClip([],0),-1)
  assert.equal(startingClip(cuts,48),0)
  assert.equal(startingClip(cuts,250),4)
  assert.deepEqual(cuts.map(c=>c.start),[2,6,10,17,21,25])
  cuts[0].text = 'A supplied caption.'
  assert.equal(startingClip(cuts,250),0)
  cuts[1].rank = 5
  assert.equal(startingClip(cuts,250),1)
})

test('book, podcast, archive and chapter links resolve only to reviewed material', () => {
  for (const link of [book.page,book.rss+'/',book.page+'?ref=other','https://archive.org/details/'+book.item])
    assert.deepEqual(readingLink(link),{book:true})
  const approved = chapters(data)
  assert.equal(approved.length,1)
  assert.equal(approved[0].title,'Morbror Ruben')
  assert.deepEqual(readingLink(approved[0].audio),{book:true,chapter:'03'})
  for (const url of [book.page+'other',book.rss+'1','https://librivox.org.invalid/rss/17645',
    'https://foo@librivox.org/rss/17645',book.rss.replace('https:','http:'),'anything'])
    assert.equal(readingLink(url),null)
  assert.deepEqual(chapters({...data,files:[{...data.files[0],size:113}]}),[])
  assert.deepEqual(chapters({...data,files:[{...data.files[0],sha1:'unknown'}]}),[])
  assert.deepEqual(chapters({...data,metadata:{identifier:'other'}}),[])
})

test('printed matching needs a complete and unambiguous sentence', () => {
  const original = 'Hur ser den ut? Hon var snart här. Jag kommer till dig. Jag kommer till dig.'
  const text = bookText('_A_\n\n'+original+'\n\n[13] footnote\n\n_B_ tail', 'A','B')
  const find = sentenceIndex(text)
  assert.equal(find('hur ser den UT.'),'Hur ser den ut?')
  assert.equal(find('HON VAR snart här'),'Hon var snart här.')
  assert.equal(find('hon var snart'),undefined)
  assert.equal(find('jag kommer till dig'),null)
  assert.throws(()=>bookText('No matching title','A','B'))
})

test('dialogue stays readable when an isolated sentence cuts across quotation marks', () => {
  const match = sentenceIndex('” -- ‘Kanske’, sa hon, ‘är vi där snart? “Vi är här”, sa han.')
  assert.equal(match('Kanske sa hon är vi där snart'),'Kanske, sa hon, är vi där snart?')
  assert.equal(match('vi är här sa han'),'Vi är här, sa han.')
})

test('a checksummed interval includes playback context and compensates for codec delay', () => {
  const packets = Array.from({length:30},(_,i)=>({pos:10*i,pts_time:i}))
  const bytes = Buffer.alloc(300,3)
  const range = packetRange(packets,{start:10,end:14},bytes,.05)
  assert.equal(range.from,50)
  assert.equal(range.to,190)
  assert.equal(range.offset,4.95)
  assert.equal(range.hash,createHash('sha256').update(bytes.subarray(50,190)).digest('hex'))
  assert.throws(()=>packetRange(packets,{start:2,end:3},bytes))
})

test('timed text remains distinct from acoustic candidates and silence is excluded', () => {
  const samples = new Float32Array(6*16000).fill(.2,3200,36000).fill(.15,54000,88000)
  const text = [{start:.1,end:2.45,text:'En bra mening.',source:'Publisher captions'},
    {start:2.6,end:3.1,text:'Silent.'}]
  const timed = prepareClips(samples,text)
  assert.equal(timed.length,2)
  assert.equal(timed[1].text,undefined)
  assert.ok(timed[1].start >= 3.1)
  assert.equal(timed[0].source,'Publisher captions')
  assert.equal(timed[0].hint,'Sentence')
  const inferred = prepareClips(samples,[])
  assert.equal(inferred.length,2)
  assert.ok(inferred.every(c=>!c.text && c.hint==='Quiet edges'))
})
