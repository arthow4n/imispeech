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

// Stream only pinned, public inference dependencies. No caller headers or URLs pass upstream.
const runtime = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/'
const dependencies = new Map()
for (const file of ['transformers.min.js','ort-wasm-simd-threaded.jsep.mjs','ort-wasm-simd-threaded.jsep.wasm']) {
  dependencies.set('/engine/'+file,runtime+file)
}
for (const [model, revision] of [
  ['onnx-community/kb-whisper-tiny-ONNX','7b613f21a08eb56429420a486c47bd8a66dbe507'],
  ['Xenova/whisper-tiny','5332fcc35e32a33b86612b9a57a89be7906102b1']
]) {
  for (const file of ['tokenizer.json','tokenizer_config.json','config.json','preprocessor_config.json',
    'generation_config.json','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx']) {
    dependencies.set('/engine/'+model+'/resolve/main/'+file,
      'https://huggingface.co/'+model+'/resolve/'+revision+'/'+file)
  }
}

export async function engineAsset(path, get = fetch) {
  const source = dependencies.get(path)
  if (!source) return new Response(null,{status:404})
  try {
    const upstream = await get(source,{redirect:'follow'})
    if (!upstream.ok || upstream.headers.get('Content-Type')?.includes('text/html')) {
      return new Response(null,{status:502,headers:{'X-Asset-Status':String(upstream.status)}})
    }
    const mime = path.endsWith('.wasm') ? 'application/wasm' : path.endsWith('.js') ||
      path.endsWith('.mjs') ? 'text/javascript' : path.endsWith('.json') ? 'application/json' : 'application/octet-stream'
    return new Response(upstream.body,{headers:{
      'Content-Type':mime, 'Cache-Control':'private,max-age=604800','X-Content-Type-Options':'nosniff'
    }})
  } catch {
    return new Response(null,{status:502})
  }
}

export default {
  async fetch(request) {
    const path = new URL(request.url).pathname
    if (path.startsWith('/engine/')) {
      return request.method === 'GET' ? engineAsset(path) : new Response(null,{status:405})
    }
    if (path === '/meny') return listMeny(request, fetch, assets.catalog)
    const file = assets[path === '/' ? '/index.html' : path]
    if (!Array.isArray(file)) return new Response('Not found',{status:404})
    if (file[0] === 'audio/wav') {
      const bytes = Uint8Array.from(atob(file[1]), char => char.charCodeAt(0))
      return new Response(bytes, {headers:{'Content-Type':file[0],'Cache-Control':'private,max-age=86400'}})
    }
    if (file[0] === 'application/rss+xml') {
      const origin = new URL(request.url).origin
      const xml = file[1].replace('url="everyday.wav"', 'url="'+origin+'/everyday.wav"')
        .replace('<link>./</link>', '<link>'+origin+'/</link>')
      return new Response(xml,{headers:{'Content-Type':file[0]+'; charset=utf-8'}})
    }
    return new Response(file[1],{headers:{'Content-Type':file[0]+'; charset=utf-8','Referrer-Policy':'no-referrer'}})
  }
}
