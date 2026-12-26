// Platform Wasm loader for optional --physics rapier builds. Never imported in planck builds.
import {initRapier} from '@dimforge/rapier2d'

// Rapier 0.21 reads the clock on the first World.step(). Match wasm-bindgen's
// lookup order, including mini-game adapters with a separate window or self.
function ensureMiniClock() {
  const scope = (typeof self !== 'undefined' ? self : null)
    ?? (typeof window !== 'undefined' ? window : null)
    ?? (typeof globalThis !== 'undefined' ? globalThis : null)
    ?? (typeof global !== 'undefined' ? global : null)
  if (scope && scope.performance == null) {
    const origin = Date.now()
    let elapsed = 0
    scope.performance = {now() {
      elapsed = Math.max(elapsed, Date.now() - origin)
      return elapsed
    }}
  }
  if (typeof scope?.performance?.now !== 'function')
    throw Error('Rapier physics requires performance.now() on the Wasm host')
}

export async function bootWithRapier(file, sdk, boot) {
  try {
    await initRapier(loadRapierWasm(file, sdk))
    if (sdk) ensureMiniClock()
  } catch (error) {
    console.error('Rapier initialization failed for ' + file + '. Check the Wasm file and host support or export with --physics planck.', error)
    return
  }
  try {
    await boot()
  } catch (error) {
    console.error('Game startup failed', error)
  }
}

async function instantiateBytes(data, imports, file) {
  const bytes = ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)
  if (bytes[0] !== 0 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d)
    throw Error('Expected uncompressed Wasm in ' + file + '. Re-export and deploy the matching .wasm file.')
  const res = await WebAssembly.instantiate(bytes, imports)
  return (res.instance ?? res).exports
}

export function loadRapierWasm(file, sdk) {
  return async imports => {
    const miniWasm = typeof TTWebAssembly !== 'undefined' ? TTWebAssembly
      : typeof WXWebAssembly !== 'undefined' ? WXWebAssembly : null
    if (typeof miniWasm?.instantiate === 'function') {
      let res
      try {
        res = await miniWasm.instantiate(file, imports)
      } catch {
        res = await miniWasm.instantiate('/' + file, imports)
      }
      return (res?.instance ?? res).exports
    }
    if (typeof WebAssembly === 'undefined' || typeof WebAssembly?.instantiate !== 'function')
      throw Error('Rapier requires TTWebAssembly, WXWebAssembly or WebAssembly.instantiate')
    const fs = sdk?.getFileSystemManager?.()
    if (typeof fs?.readFile === 'function') {
      const bytes = await new Promise((resolve, reject) => {
        fs.readFile({
          filePath: file, success: r => resolve(r?.data),
          fail: e => reject(Error('Wasm read failed ' + file + ': ' + (e?.errMsg ?? e?.message ?? e)))
        })
      })
      return instantiateBytes(bytes, imports, file)
    }
    if (typeof fetch !== 'function')
      throw Error('Rapier requires FileSystemManager.readFile or fetch when no native Wasm loader is available')
    const response = await fetch(file)
    if (!response.ok) throw Error('Wasm HTTP ' + response.status + ' ' + file)
    if (!sdk && String(file).endsWith('.wasm') && typeof WebAssembly.instantiateStreaming === 'function') {
      try {
        const res = await WebAssembly.instantiateStreaming(response.clone(), imports)
        return res.instance.exports
      } catch {}
    }
    return instantiateBytes(await response.arrayBuffer(), imports, file)
  }
}
