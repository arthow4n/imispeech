// Fixed publisher metadata only. No caller-supplied destinations, headers or audio.
export async function listMeny(request, get = fetch) {
  if (request.method !== 'GET') return new Response(null,{status:405})
  try {
    const result = await get('https://public-api.sr.se/rss/meny', {
      redirect:'error', signal:AbortSignal.timeout(15000)
    })
    if (!result.ok) throw new Error()
    const reader = result.body.getReader()
    const chunks = []
    let size = 0
    while (true) {
      const {value,done} = await reader.read()
      if (done) break
      size += value.length
      if (size > 5_000_000) {
        await reader.cancel()
        throw new Error()
      }
      chunks.push(value)
    }
    return new Response(new Blob(chunks), {headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'private,max-age=900'}})
  } catch {
    return new Response('Episode list unavailable.',{status:502})
  }
}

export default {
  async fetch(request) {
    const path = new URL(request.url).pathname
    if (path === '/meny') return listMeny(request)
    const file = assets[path === '/' ? '/index.html' : path]
    if (!Array.isArray(file)) return new Response('Not found',{status:404})
    return new Response(file[1],{headers:{'Content-Type':file[0]+'; charset=utf-8','Referrer-Policy':'no-referrer'}})
  }
}
