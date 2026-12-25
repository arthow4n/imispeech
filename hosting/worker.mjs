// Fixed publisher metadata only. No caller-supplied destinations, headers or audio.
export async function listMeny(request, get = fetch, catalog) {
  if (request.method !== 'GET') return new Response(null,{status:405})
  let stage = "request"
  try {
    const result = await get('https://public-api.sr.se/rss/meny', {
      redirect:'manual', headers:{Accept:'application/rss+xml, application/xml, text/xml'},
      signal:AbortSignal.timeout(15000)
    })
    stage = 'publisher-' + result.status
    if (!result.ok) throw new Error()
    stage = "read"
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
    stage = "response"
    return new Response(new Blob(chunks), {headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'private,max-age=900'}})
  } catch {
    if (catalog) return new Response(catalog,{headers:{
      'Content-Type':'text/plain; charset=utf-8',
      'Cache-Control':'private,max-age=900',
      'X-Feed-Source':'saved',
      'X-Feed-Stage':stage
    }})
    return new Response('Episode list unavailable.',{status:502,headers:{'X-Feed-Stage':stage}})
  }
}

export default {
  async fetch(request) {
    const path = new URL(request.url).pathname
    if (path === '/meny') return listMeny(request, fetch, assets.catalog)
    const file = assets[path === '/' ? '/index.html' : path]
    if (!Array.isArray(file)) return new Response('Not found',{status:404})
    return new Response(file[1],{headers:{'Content-Type':file[0]+'; charset=utf-8','Referrer-Policy':'no-referrer'}})
  }
}
