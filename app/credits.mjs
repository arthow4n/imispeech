import {book} from './book.mjs'
import {clock} from './library.mjs'

const credits = {
  nst:['Real speakers reading Swedish sentences. Text from the NST Swedish ASR Database, National Library of Norway. Recordings were trimmed, filtered and converted to MP3.',
    ['NST Swedish ASR Database','https://www.nb.no/sprakbanken/ressurskatalog/en/oai-nb-no-sbr-56/'],
    ['CC0','https://creativecommons.org/publicdomain/zero/1.0/']],
  rixvox:['Parliamentary speech from KBLab, National Library of Sweden. Faton Rekathati, RixVox (2023). Källa: Sveriges riksdag. The short excerpts were cut, filtered, checked against the spoken words and converted to MP3.',
    ['RixVox · original edition','https://huggingface.co/datasets/KBLab/rixvox/blob/9b2b6066ee184faf436363ff0823f2e465ccfb31/README.md'],
    ['CC BY 4.0','https://creativecommons.org/licenses/by/4.0/']],
  librivox:['Selma Lagerlöf, Valda berättelser, edited by Jules Mauritzson. Read in Swedish by Anna Sofia Andersson for LibriVox. The recordings are dedicated to the public domain in the US.',
    ['Book and reader',book.page],['Printed text','https://www.gutenberg.org/ebooks/51440'],['Rights','https://librivox.org/pages/public-domain/']],
  fleurs:['Google FLEURS, Conneau et al. (2022), Swedish development recording 10929469410384465728. Converted to mono 16 kHz PCM with the original transcript.',
    ['Google FLEURS','https://huggingface.co/datasets/google/fleurs'],['CC BY 4.0','https://creativecommons.org/licenses/by/4.0/']],
  synthetic:['Original practice text spoken by a synthetic Swedish voice.', ['Piper voice','https://huggingface.co/rhasspy/piper-voices/blob/main/sv/sv_SE/nst/medium/MODEL_CARD']],
  import:['This clip comes from the audio you selected. Check the source and boundaries by listening. The app cannot separate speakers or detect background music.']
}
export function provenance(pack,clip) {
  if (!clip.text) return clip.hint || 'Audio only'
  return clip.source || ({nst:'NST · Original script',rixvox:'RixVox · Checked excerpt',
    fleurs:'FLEURS · Original script'})[pack.credit] || clip.hint || 'Audio only'
}
export function details(pack,clip) {
  const div = document.getElementById('details')
  div.replaceChildren()
  function line(text,tag='p') {
    const entry = document.createElement(tag)
    entry.textContent = text
    div.append(entry)
    return entry
  }
  line(pack.title,'h3')
  line([pack.locale,clock(clip.start)+' – '+clock(clip.end),provenance(pack,clip)].join(' · '))
  if (clip.origin) {
    const [name,start,end] = clip.origin
    line('Source excerpt '+name+' · '+start+'–'+end+' s').className = 'meta'
  }
  if (clip.source === 'Book text · matched audio')
    line('The recognizer matched a complete printed sentence in the original passage and a compressed copy. It can still mishear the same words on another recording.')
  if (clip.source === 'Machine transcript') {
    line('The recognizer supplied these words from the selected audio. Check them by listening.')
    if (clip.hint === 'Check cut') line('Speech may continue beyond this cut. Play it in context.')
  }
  if (clip.source === 'Publisher captions') line('The publisher supplied timed words. They may be automatically generated.')
  const [text,...links] = credits[pack.credit] || credits.import
  line(text)
  const footer = line('')
  for (const [i,[label,url]] of links.entries()) {
    const a = document.createElement('a')
    a.href = url
    a.target = '_blank'
    a.rel = 'noreferrer'
    a.textContent = label
    if (i) footer.append(' · ')
    footer.append(a)
  }
  document.getElementById('credits').showModal()
}
