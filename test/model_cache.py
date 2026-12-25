"""Load unmodified weights in small chunks to stay within browser driver limits."""
from pathlib import Path


def use_cache(page, directory, model):
    root = Path(directory)
    runtime = root / 'node_modules/@huggingface/transformers/dist'
    weights = root / 'models' / model
    headers = {'Access-Control-Allow-Origin': '*'}
    page.route('https://cdn.jsdelivr.net/**', lambda r: r.fulfill(
        path=runtime / r.request.url.split('/')[-1], headers=headers))
    prefix = f'https://huggingface.co/{model}/resolve/main/'
    page.route(prefix + '**', lambda r: r.fulfill(
        path=weights / r.request.url.removeprefix(prefix), headers=headers))
    decoder = 'onnx/decoder_model_merged_quantized.onnx'
    path = weights / decoder
    if path.stat().st_size < 50_000_000:
        return

    def chunk(route):
        offset = int(route.request.url.split('/')[-1])
        with path.open('rb') as source:
            source.seek(offset)
            route.fulfill(body=source.read(4_000_000), headers=headers)

    page.route('https://fixtures.test/**', chunk)
    page.evaluate("""async ([key,size]) => {
        const parts = []
        for (let i = 0; i < size; i += 4000000) {
            const res = await fetch('https://fixtures.test/' + i)
            parts.push(await res.arrayBuffer())
        }
        const blob = new Blob(parts)
        if (blob.size !== size) throw Error('Incomplete test model')
        const cache = await caches.open('transformers-cache')
        await cache.put(key, new Response(blob))
    }""", [prefix+decoder, path.stat().st_size])
