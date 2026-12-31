const $ = id => document.getElementById(id)
export const clock = seconds => Math.floor(seconds/60)+':'+String(Math.floor(seconds)%60).padStart(2,'0')
export const length = clip => (clip.end-clip.start).toFixed(1)+' s'
const key = (pack,index) => pack.id+'/'+index
const locale = 'sv-SE'
const fallback = {title:'News in Swedish',id:'news',credit:'fleurs',url:'swedish.wav',
  clips:[{text:'USA:s president George W. Bush välkomnade beskedet.',start:0,end:5.76}]}

export async function library(onChoose,onBrowse) {
  let catalog = []
  try {
    const signal = AbortSignal.timeout?.(12000)
    const result = await (await fetch('library.json',{signal})).json()
    if (Array.isArray(result)) catalog = result
  } catch { /* A stalled or missing collection can still use the bundled sample. */ }
  const packs = [...catalog,fallback].map(pack => ({...pack,locale}))
  const saved = new Set()
  try {
    const keys = JSON.parse(localStorage.getItem('imispeech-saved') || '[]')
    for (const id of keys) if (typeof id === 'string' && !id.startsWith('import-')) saved.add(id)
  } catch { /* Private browsing may disallow storage. */ }
  const recent = []
  const select = $('collection')
  const query = $('query')
  const small = matchMedia('(max-width:900px)')
  let notice
  let active, index, mode = 'all', nextId = 0

  function move() {
    $('sheet').close()
    $(small.matches ? 'sheet' : 'wide').append($('library'))
    $('browse').setAttribute('aria-haspopup',small.matches ? 'dialog' : 'listbox')
  }
  small.addEventListener('change',move)
  move()

  function options() {
    select.replaceChildren(...packs.map(pack => new Option(pack.title+' · '+pack.clips.length,pack.id)))
  }

  function draw() {
    $('collections').hidden = mode !== 'all' || !!query.value
    for (const button of $('filters').children)
      button.setAttribute('aria-pressed',button.dataset.mode === mode)
    const entries = []
    const search = query.value.trim().normalize().toLocaleLowerCase()
    for (const pack of packs) {
      if (!search && mode === 'all' && pack.id !== select.value) continue
      for (const [i,clip] of pack.clips.entries()) {
        const id = key(pack,i)
        if (mode === 'saved' && !saved.has(id)) continue
        if (mode === 'recent' && !recent.includes(id)) continue
        if (search && !(pack.title+' '+(clip.text || '')).normalize().toLocaleLowerCase().includes(search)) continue
        entries.push({id,pack,clip,i})
      }
    }
    if (mode === 'recent') entries.sort((a,b) => recent.indexOf(a.id)-recent.indexOf(b.id))
    const list = $('clips')
    list.replaceChildren()
    let limit = 50
    const more = () => {
      const remaining = entries.slice(limit-50,limit)
      for (const {id,pack,clip,i} of remaining) {
        const b = document.createElement('button')
        b.type = 'button'
        b.setAttribute('aria-pressed',active===pack && index===i)
        b.innerHTML = '<span class="clipIcon"><svg><use href="#play"/></svg></span><span></span>'
        const label = b.lastElementChild
        const seconds = length(clip)
        label.textContent = clip.text || 'Clip at '+clock(clip.start)
        label.lang = clip.text ? pack.locale : 'en'
        const detail = document.createElement('small')
        detail.lang = 'en'
        const origin = pack.imported ? clock(clip.start) : null
        const hint = clip.source || clip.hint
        detail.textContent = [(mode !== 'all' || search) ? pack.title : null,origin,seconds,hint].filter(Boolean).join(' · ')
        label.append(detail)
        if (saved.has(id)) b.insertAdjacentHTML('beforeend','<svg class="marked" aria-label="Saved"><use href="#bookmark"/></svg>')
        b.onclick = () => {
          $('sheet').close()
          onChoose(pack,i,true)
        }
        list.append(b)
      }
      if (entries.length > limit) {
        const button = document.createElement('button')
        button.textContent = 'Show more clips'
        button.onclick = () => { button.remove(); limit+=50; more() }
        list.append(button)
      }
    }
    if (mode === 'all' && !search && active?.id === select.value && index >= 50) {
      // Keep the current selection accessible even deep into a long episode.
      const selected = entries.splice(index,1)[0]
      if (selected) entries.unshift(selected)
    }
    more()
    if (!entries.length) {
      const text = document.createElement('p')
      text.textContent = search ? 'No phrases found.' : mode === 'saved'
        ? 'Tap the bookmark on a clip to keep it here.' : 'Clips you listen to will appear here.'
      list.append(text)
    }
  }
  function open() {
    onBrowse()
    select.value = active.id
    query.value = ''
    mode = 'all'
    draw()
    if (small.matches) $('sheet').showModal()
    else {
      select.focus()
      try { select.showPicker?.() } catch { /* The native field is already focused. */ }
    }
    const list = $('clips')
    const current = list.querySelector('[aria-pressed=true]')
    if (current) list.scrollTop += current.getBoundingClientRect().top - list.getBoundingClientRect().top
  }
  $('browse').onclick = open
  $('closeLibrary').onclick = () => $('sheet').close()
  for (const button of $('filters').children) button.onclick = () => {
    mode = button.dataset.mode
    query.value = ''
    draw()
    $('clips').scrollTop = 0
  }
  query.oninput = select.onchange = () => { draw(); $('clips').scrollTop = 0 }
  function bookmark() {
    const isSaved = saved.has(key(active,index))
    $('save').setAttribute('aria-pressed',isSaved)
    $('save').setAttribute('aria-label',isSaved ? 'Remove saved clip' : active.imported ? 'Save clip for this session' : 'Save clip')
  }
  $('save').onclick = () => {
    const id = key(active,index)
    if (saved.has(id)) saved.delete(id)
    else saved.add(id)
    let durable = !active.imported
    try { localStorage.setItem('imispeech-saved',JSON.stringify([...saved].filter(k=>!k.startsWith('import-')))) }
    catch { durable = false }
    clearTimeout(notice)
    $('saveState').textContent = !saved.has(id) ? 'Removed from Saved' : durable
      ? 'Saved on this device' : active.imported ? 'Saved until the next import or reload' : 'Saved until reload'
    notice = setTimeout(() => { $('saveState').textContent = '' },1800)
    bookmark()
    draw()
  }
  // A deliberate skip previews the requested clip. The end of playback
  // always stays on that clip so the learner decides when to move on.
  $('previous').onclick = () => onChoose(active,(index+active.clips.length-1)%active.clips.length,true)
  $('following').onclick = () => onChoose(active,(index+1)%active.clips.length,true)
  options()
  return {
    initial:packs[0],
    hasFeed:catalog.length > 0,
    select(pack,i) {
      $('saveState').textContent = ''
      active = pack
      index = i
      select.value = pack.id
      $('title').textContent = pack.title
      $('position').textContent = (i+1)+' / '+pack.clips.length
      $('previous').hidden = $('following').hidden = pack.clips.length === 1
      bookmark()
      draw()
    },
    add(pack) {
      pack.id = 'import-'+(++nextId)
      pack.imported = true
      const previous = packs.find(item => item.imported)
      if (previous) {
        for (let i=recent.length-1; i>=0; i--) if (recent[i].startsWith('import-')) recent.splice(i,1)
        packs.splice(packs.indexOf(previous),1)
        for (const id of saved) if (id.startsWith('import-')) saved.delete(id)
      }
      packs.unshift(pack)
      mode = 'all'
      query.value = ''
      options()
      return previous
    },
    listened() {
      const id = key(active,index)
      if (recent.includes(id)) recent.splice(recent.indexOf(id),1)
      recent.unshift(id)
      if (recent.length > 40) recent.pop()
    },
    refresh:draw
  }
}
