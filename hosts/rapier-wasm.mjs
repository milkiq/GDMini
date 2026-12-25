// Platform Wasm loader for optional --physics rapier builds. Never imported in planck builds.
export function loadRapierWasm(file, sdk) {
  return async imports => {
    const miniWasm = typeof TTWebAssembly !== 'undefined' ? TTWebAssembly
      : typeof WXWebAssembly !== 'undefined' ? WXWebAssembly : null
    if (miniWasm?.instantiate) {
      let res
      try {
        res = await miniWasm.instantiate(file, imports)
      } catch {
        res = await miniWasm.instantiate('/' + file, imports)
      }
      return (res?.instance ?? res).exports
    }
    if (sdk?.getFileSystemManager) {
      const fs = sdk.getFileSystemManager()
      const bytes = await new Promise((resolve, reject) => {
        fs.readFile({ filePath: file, success: r => resolve(r.data), fail: e => reject(Error(e?.errMsg ?? 'Wasm read failed')) })
      })
      const res = await WebAssembly.instantiate(bytes, imports)
      return (res.instance ?? res).exports
    }
    const response = await fetch(file)
    if (!response.ok) throw Error('Wasm HTTP ' + response.status + ' ' + file)
    if (typeof WebAssembly.instantiateStreaming === 'function') {
      try {
        const res = await WebAssembly.instantiateStreaming(response.clone(), imports)
        return res.instance.exports
      } catch {}
    }
    const bytes = await response.arrayBuffer()
    const res = await WebAssembly.instantiate(bytes, imports)
    return res.instance.exports
  }
}
