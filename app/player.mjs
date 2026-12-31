import { waveform } from './acoustics.mjs'
import { wav } from './clips.mjs'
import { rate } from './import.mjs'

const $ = id => document.getElementById(id)
const icon = (id,name) => $(id).querySelector('use').setAttribute('href','#'+name)

export function createPlayer(onListen, onError, onChange) {
  const player = $('player')
  const seek = $('seek')
  let reference, take, context, mode, url, animation, speed = 1
  let position = 0, bars = [], listened = false, side

  function paint(fraction) {
    const amount = Math.max(0,Math.min(1,fraction || 0))
    seek.value = Math.round(amount*1000)
    seek.setAttribute('aria-valuetext',Math.round(amount*100)+' percent')
    bars.forEach((bar,i) => bar.classList.toggle('played', i < bars.length * amount))
  }
  function state(next) {
    side = next
    const listening = next === 'listen'
    const paused = next === 'paused'
    const label = listening ? 'Pause' : paused ? 'Resume' : take ? 'Reference' : listened ? 'Replay' : 'Listen'
    icon('listen', listening ? 'pause' : 'play')
    $('listenLabel').textContent = label
    $('listen').setAttribute('aria-label',label === 'Listen' ? 'Listen to reference' : label === 'Reference' ? 'Play reference' : label+' reference')
    for (const id of ['mine','pair','context']) {
      const active = id === mode
      const button = $(id)
      button.classList.toggle('playing', active)
      icon(id,active ? 'stop' : id === 'pair' ? 'headphones' : 'play')
      const normal = {pair:'Hear both',mine:'Play mine',context:'In context'}[id]
      button.lastChild.nodeValue = !active ? normal : id !== 'pair' ? 'Stop'
        : side === 'mine' ? 'Your take' : 'Reference'
      const action = {pair:'both recordings',mine:'your take',context:'reference in context'}[id]
      button.setAttribute('aria-label',active ? 'Stop '+action : normal)
    }
    $('studio').dataset.playing = next || ''
    onChange(next, listened)
  }
  function animate() {
    if (mode === 'listen') paint(player.currentTime/player.duration)
    if (mode === 'pair') {
      const elapsed = player.currentTime - reference.length/rate
      paint(player.currentTime * rate/reference.length)
      const next = elapsed > .32 ? 'mine' : 'reference'
      if (side !== next) state(next)
    }
    if (mode && !player.paused) animation = requestAnimationFrame(animate)
  }
  function stop() {
    cancelAnimationFrame(animation)
    mode = null
    position = 0
    player.pause()
    player.removeAttribute('src')
    player.load()
    if (url) URL.revokeObjectURL(url)
    url = null
    paint(0)
    state(null)
  }
  function resume() {
    const target = url
    player.play().then(() => {
      if (url !== target) return
      cancelAnimationFrame(animation)
      animate()
    }).catch(e => {
      if (url === target && e.name !== 'AbortError') failed(e)
    })
  }
  function play(id) {
    const start = position
    const same = mode === id
    if (id === 'listen' && same) {
      if (!player.paused) {
        player.pause()
        cancelAnimationFrame(animation)
        state('paused')
      } else {
        resume()
        state('listen')
      }
      return
    }
    stop()
    if (same || !reference || (id === 'pair' && !take)) return
    let audio = {listen:reference,mine:take,context}[id]
    if (id === 'pair') {
      // One continuous file keeps the A/B replay within one user gesture on mobile.
      audio = new Float32Array(reference.length + Math.round(.32*rate) + take.length)
      audio.set(reference)
      audio.set(take,audio.length-take.length)
    }
    if (!audio) return
    if (id !== 'mine') onListen()
    mode = id
    const blob = audio instanceof Blob ? audio : wav(audio,rate,{start:0,end:audio.length/rate})
    url = URL.createObjectURL(blob)
    player.src = url
    player.playbackRate = speed
    if (id === 'listen' && start) player.currentTime = start * audio.length/rate
    state(id === 'pair' ? 'reference' : id)
    resume()
  }
  function failed(error) {
    const output = /sink|audio output/i.test(player.error?.message || '')
    stop()
    onError(output ? 'No audio output. Check your speakers or headphones and try again.'
      : error?.name === 'NotAllowedError' ? 'Your browser paused playback. Tap the play button to listen.'
      : 'Playback failed. Try again or choose another clip.')
  }
  player.onended = () => {
    if (!mode) return
    if (mode !== 'mine') listened = true
    stop()
  }
  player.onerror = () => { if (mode && player.getAttribute('src')) failed() }
  for (const id of ['listen','mine','pair','context']) $(id).onclick = () => play(id)
  $('speed').onclick = () => {
    speed = speed === 1 ? .8 : speed === .8 ? .65 : 1
    $('speed').textContent = speed+'×'
    $('speed').setAttribute('aria-label','Listening speed '+speed+' times. Tap to change.')
    if (mode) player.playbackRate = speed
  }
  seek.oninput = () => {
    const fraction = Number(seek.value)/1000
    if (!reference) return
    if (mode === 'listen') player.currentTime = fraction * reference.length/rate
    else {
      stop()
      position = fraction
    }
    paint(fraction)
  }
  return {
    stop,
    playReference:() => play('listen'),
    setTake(samples) {
      take = samples
      if (!mode) state(null)
    },
    setReference(samples, nearby) {
      listened = false
      stop()
      reference = samples
      context = nearby
      take = null
      $('context').hidden = !nearby
      bars = samples ? waveform(samples).map((value,i) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg','rect')
        const height = Math.max(3,value*46)
        for (const [key,v] of Object.entries({x:i*4+.5,y:24-height/2,width:2.6,height,rx:1.3}))
          node.setAttribute(key,v)
        return node
      }) : []
      $('bars').replaceChildren(...bars)
    }
  }
}
