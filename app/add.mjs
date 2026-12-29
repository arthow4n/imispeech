import { book } from './book.mjs'
import { findEpisodes, importSpeech, ImportError } from './import.mjs'
import { broadcaster } from './podcast.mjs'
import { clock } from './library.mjs'

const $ = id => document.getElementById(id)
const dialog = $('importer')
const list = $('episodes')

export function importer(hasFeed, stop, accept) {
  let current, last
  const status = text => { $('progress').textContent = text }
  function busy(value) {
    for (const id of ['download','fileChoice','url','locale','suggestions','episodes']) $(id).inert = value
    $('cancel').hidden = !value
    $('retryImport').hidden = true
    $('progress').classList.remove('error')
  }
  function cancel() {
    current?.abort()
    current = null
    status('')
    busy(false)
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
    $('suggestions').hidden = true
    status(message)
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
      list.append(entry)
    }
    $('importState').scrollIntoView({block:'nearest'})
  }
  async function start(source) {
    cancel()
    stop()
    const job = current = new AbortController()
    const timer = setTimeout(() => job.abort(),typeof source === 'string' ? 45000 : 120000)
    const show = text => {
      if (current !== job) return
      status(text)
      if (dialog.open) $('importState').scrollIntoView({block:'nearest'})
    }
    last = source
    busy(true)
    try {
      let episode = source
      if (typeof source === 'string') {
        list.replaceChildren()
        const result = await findEpisodes(source,job.signal,show)
        if (current !== job) return
        if (result.items) return showEpisodes(result.items,result.message)
        episode = result.episode
      }
      const pack = await importSpeech(episode,episode.chapter ? 'sv-SE' : language(),job.signal,show)
      if (current !== job) return
      dialog.close()
      accept(pack)
    } catch (e) {
      if (current !== job) return
      busy(false)
      const message = e instanceof ImportError ? e.message : job.signal.aborted
        ? 'This source took too long. Try again or choose a file.'
        : 'This browser could not reach the source. Check the link or choose a file.'
      status(message)
      $('progress').classList.add('error')
      $('retryImport').hidden = false
      $('importState').scrollIntoView({block:'nearest'})
    } finally {
      clearTimeout(timer)
      if (current === job) {
        current = null
        if ($('retryImport').hidden) busy(false)
      }
    }
  }
  function open() {
    $('sheet').close()
    stop()
    dialog.showModal()
    dialog.scrollTop = 0
    dialog.querySelector('[data-close]').focus()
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
  $('url').oninput = () => {
    list.replaceChildren()
    $('suggestions').hidden = false
    busy(false)
    status('')
  }
  $('fileChoice').onclick = () => $('file').click()
  $('file').onchange = event => {
    const file = event.target.files[0]
    if (file) start({file})
    event.target.value = ''
  }
  $('locale').onchange = () => {
    try { language() } catch (e) { status(e.message) }
  }
  $('cancel').onclick = cancel
  $('retryImport').onclick = () => start(last)
  dialog.onclose = () => {
    cancel()
    last = null
    list.replaceChildren()
    $('suggestions').hidden = false
    $('url').value = ''
  }
}
