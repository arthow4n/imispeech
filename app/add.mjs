import { book } from './book.mjs'
import { findEpisodes, importSpeech, ImportError } from './import.mjs'
import { broadcaster } from './podcast.mjs'
import { clock } from './library.mjs'

const $ = id => document.getElementById(id)
const dialog = $('importer')
const list = $('episodes')

export function importer(hasFeed, stop, accept) {
  let current, last, listTitle = ''

  // Keep the source, episode choices and current clip intact until a new
  // collection is actually usable. Cancel returns to the last choice.
  function view(step,message = '',retryable = false) {
    const source = step === 'source'
    const busy = step === 'busy'
    const failed = step === 'error'
    dialog.dataset.step = step
    $('addTitle').textContent = busy ? 'Preparing audio' : failed ? 'Couldn’t open audio'
      : source ? 'Add audio' : 'Choose audio'
    for (const id of ['linkForm','options','suggestions','rights']) $(id).hidden = !source
    $('fileChoice').hidden = busy
    $('another').hidden = source || busy
    $('cancel').hidden = !busy
    $('retryImport').hidden = !failed || !retryable
    $('editLink').hidden = !failed || retryable || last !== $('url').value.trim()
    $('progress').classList.toggle('error',failed)
    $('progress').textContent = message
    list.hidden = step !== 'episodes'
    dialog.scrollTop = 0
  }

  function back() {
    const showList = listTitle && dialog.dataset.step !== 'episodes'
    current?.abort()
    current = null
    last = null
    if (showList) view('episodes',listTitle)
    else {
      list.replaceChildren()
      listTitle = ''
      view('source')
    }
  }

  function language() {
    try {
      const lang = new Intl.Locale($('locale').value.trim())
      $('currentLanguage').textContent = new Intl.DisplayNames(['en'],{type:'language'}).of(lang.language)
      return lang.toString()
    } catch {
      $('options').open = true
      throw new ImportError('Choose a valid language, for example sv-SE.')
    }
  }

  function showEpisodes(items, message) {
    list.replaceChildren()
    listTitle = message
    for (const item of items) {
      const restricted = item.restricted || broadcaster(new URL(item.audio))
      const entry = document.createElement(restricted ? 'a' : 'button')
      entry.className = 'episode'
      const label = document.createElement('span')
      label.textContent = item.title
      const date = new Date(item.date)
      const extra = document.createElement('small')
      extra.textContent = [
        !isNaN(date) && date.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}),
        item.seconds && clock(item.seconds),
        restricted ? 'Listen on Sveriges Radio' : item.captions && 'Captions available'
      ].filter(Boolean).join(' · ')
      label.append(extra)
      entry.append(label)
      if (restricted) {
        entry.href = item.link && broadcaster(new URL(item.link)) ? item.link : 'https://www.sverigesradio.se/poddar/meny'
        entry.rel = 'noreferrer'
        entry.target = '_blank'
      } else entry.onclick = () => start(item)
      entry.insertAdjacentHTML('beforeend',restricted
        ? '<svg aria-hidden="true"><use href="#external"/></svg>'
        : '<svg aria-hidden="true"><use href="#right"/></svg>')
      list.append(entry)
    }
    view('episodes',message)
    list.scrollTop = 0
  }

  async function start(source) {
    if (current) return
    stop()
    document.activeElement?.blur()
    const job = current = new AbortController()
    const timer = setTimeout(() => job.abort(),typeof source === 'string' ? 45000 : 120000)
    const show = text => {
      if (current === job) $('progress').textContent = text
    }
    last = source
    view('busy','Opening audio…')
    try {
      let episode = source
      if (typeof source === 'string') {
        const result = await findEpisodes(source,job.signal,show)
        if (current !== job) return
        if (result.items) return showEpisodes(result.items,result.message)
        episode = result.episode
      }
      const pack = await importSpeech(episode,episode.chapter ? 'sv-SE' : language(),job.signal,show)
      if (current !== job || !dialog.open) return
      dialog.close()
      accept(pack)
    } catch (e) {
      if (current !== job) return
      const message = e instanceof ImportError ? e.message : job.signal.aborted
        ? 'This source took too long. Try again or choose a file.'
        : 'This browser could not reach the source. Check the link or choose a file.'
      view('error',message,!(e instanceof ImportError) || e.retryable)
    } finally {
      clearTimeout(timer)
      if (current === job) current = null
    }
  }
  function open() {
    $('sheet').close()
    stop()
    view('source')
    dialog.showModal()
  }
  $('add').onclick = open
  $('stories').onclick = () => {
    open()
    start(book.page)
  }
  $('book').onclick = () => start(book.page)
  $('feed').hidden = !hasFeed
  $('feed').onclick = () => start(new URL('voices/swedish.rss',location.href).href)
  $('linkForm').onsubmit = event => {
    event.preventDefault()
    start($('url').value.trim())
  }
  $('fileChoice').onclick = () => $('file').click()
  $('file').onchange = event => {
    const file = event.target.files[0]
    if (file) start({file})
    event.target.value = ''
  }
  $('locale').onchange = () => {
    try { language(); view('source') } catch (e) { $('progress').textContent = e.message }
  }
  $('another').onclick = $('cancel').onclick = back
  $('retryImport').onclick = () => start(last)
  $('editLink').onclick = () => {
    back()
    $('url').focus()
    $('url').select()
  }
  dialog.onclose = () => {
    current?.abort()
    current = last = null
    listTitle = ''
    list.replaceChildren()
    $('url').value = ''
  }
}
