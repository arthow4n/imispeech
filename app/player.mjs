import { waveform } from './acoustics.mjs'
import { wav } from './clips.mjs'
import {rate} from './import.mjs'

const $ = id => document.getElementById(id)
const icon = (id,name) => $(id).querySelector('use').setAttribute('href','#'+name)

export function createPlayer(onListen, onError) {
  const player = $('player')
  const seek = $('seek')
  let reference, take, context, mode, url, animation, speed = 1
  let position = 0, bars = []

  function paint(fraction) {
    const amount = Math.max(0,Math.min(1,fraction || 0))
    seek.value = Math.round(amount*1000)
    seek.setAttribute('aria-valuetext',Math.round(amount*100)+' percent')
    bars.forEach((bar,i) => bar.classList.toggle('played', i < bars.length * amount))
  }
  function animate() {
    if (mode === 'listen') paint(player.currentTime/player.duration)
    if (mode === 'pair') {
      const elapsed = player.currentTime - reference.length/rate
      paint(player.currentTime * rate/reference.length)
      $('pair').lastChild.nodeValue = elapsed > .28 ? 'Your take' : 'Reference'
    }
    if (mode) animation = requestAnimationFrame(animate)
  }
  function stop() {
    cancelAnimationFrame(animation)
    if (mode === 'listen') position = 0
    mode = null
    player.pause()
    player.removeAttribute('src')
    player.load()
    if (url) URL.revokeObjectURL(url)
    url = null
    paint(0)
    icon('listen','play')
    $('listen').setAttribute('aria-label','Play reference')
    for (const id of ['mine','pair','context']) {
      icon(id,id === 'pair' ? 'headphones' : 'play')
      $(id).lastChild.nodeValue = {pair:'Hear both',mine:'Play mine',context:'In context'}[id]
    }
  }
  function play(id) {
    const start = position
    const same = mode === id
    if (id === 'listen' && same) {
      if (!player.paused) {
        player.pause()
        cancelAnimationFrame(animation)
        icon('listen','play')
        $('listen').setAttribute('aria-label','Resume reference')
      } else {
        player.play().then(animate).catch(failed)
        icon('listen','pause')
        $('listen').setAttribute('aria-label','Pause reference')
      }
      return
    }
    stop()
    position = 0
    if (same) return
    if (!reference || (id === 'pair' && !take)) return
    if (id !== 'mine') onListen()
    let audio = {listen:reference,mine:take,context}[id]
    if (id === 'pair') {
      // One continuous file keeps the A/B replay within one user gesture on mobile.
      audio = new Float32Array(reference.length + Math.round(.32*rate) + take.length)
      audio.set(reference)
      audio.set(take,audio.length-take.length)
    }
    if (!audio) return
    mode = id
    const blob = audio instanceof Blob ? audio : wav(audio,rate,{start:0,end:audio.length/rate})
    const target = url = URL.createObjectURL(blob)
    player.src = url
    player.playbackRate = speed
    if (id === 'listen' && start) player.currentTime = start * audio.length/rate
    player.play().then(() => {
      if (url === target) animate()
    }).catch(e => { if (url === target) failed(e) })
    icon(id,id === 'listen' ? 'pause' : 'stop')
    if (id === 'listen') $('listen').setAttribute('aria-label','Pause reference')
    else $(id).lastChild.nodeValue = 'Stop'
  }
  function failed(error) {
    if (error?.name === 'AbortError') return
    stop()
    onError('Playback failed. Try again or choose another clip.')
  }
  player.onended = stop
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
    setTake(samples) { take = samples },
    setReference(samples, nearby) {
      stop()
      position = 0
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
