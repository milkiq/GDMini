// Prepare @dimforge/rapier2d and planck for ES2020 strict TypeScript, zero-leak
// esbuild tree-shaking, and mini-game host Wasm instantiation (TTWebAssembly / WXWebAssembly).
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const rapierDir = path.join(root, 'node_modules/@dimforge/rapier2d')
const planckPkgPath = path.join(root, 'node_modules/planck/package.json')

if (fs.existsSync(planckPkgPath)) {
  const pkg = JSON.parse(fs.readFileSync(planckPkgPath, 'utf8'))
  if (pkg.sideEffects !== false) {
    pkg.sideEffects = false
    fs.writeFileSync(planckPkgPath, JSON.stringify(pkg, null, 2) + '\n')
  }
}

if (fs.existsSync(rapierDir)) {
  const bgPath = path.join(rapierDir, 'rapier_wasm2d_bg.js')
  const origBg = fs.readFileSync(bgPath, 'utf8')
  const patchedBg = origBg
    .replace(
      /let cachedTextDecoder = new TextDecoder\([^)]*\);/,
      'let cachedTextDecoder = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }) : { decode: b => { let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; } };'
    )
    .replace(/cachedTextDecoder\.decode\(\);/, 'if (typeof TextDecoder !== "undefined") cachedTextDecoder.decode();')
    .replace(/new FinalizationRegistry\(/g, '/* @__PURE__ */ new FinalizationRegistry(')

  const entryShim = `
import * as bg from './rapier_wasm2d_bg.js';
export * from './exports.js';
import * as RAPIER from './exports.js';
export default RAPIER;
let _ready = false;
export function isRapierReady() { return _ready; }
export async function initRapier(loadWasm) {
  if (_ready) return;
  const imports = { './rapier_wasm2d_bg.js': bg };
  const exports = await loadWasm(imports);
  bg.__wbg_set_wasm(exports);
  if (typeof exports.__wbindgen_start === 'function') exports.__wbindgen_start();
  _ready = true;
}
`
  const outFile = path.join(rapierDir, 'dist/rapier2d.mjs')
  fs.mkdirSync(path.dirname(outFile), {recursive: true})
  await build({
    stdin: {contents: entryShim, resolveDir: rapierDir, sourcefile: 'rapier-entry.js'},
    bundle: true,
    format: 'esm',
    target: 'es2020',
    platform: 'neutral',
    outfile: outFile,
    plugins: [{
      name: 'gdmini-rapier-wasm-shim',
      setup(b) {
        b.onResolve({filter: /rapier_wasm2d$/}, () => ({path: 'rapier-wasm-virtual', namespace: 'gdmini'}))
        b.onLoad({filter: /.*/, namespace: 'gdmini'}, () => ({
          contents: 'export * from "./rapier_wasm2d_bg.js";',
          resolveDir: rapierDir,
        }))
        b.onLoad({filter: /rapier_wasm2d_bg\.js$/}, () => ({contents: patchedBg, loader: 'js'}))
      }
    }]
  })

  // Patch .d.ts files for NodeNext (.js relative extensions) and strict ES2020 (no Symbol.dispose)
  function walkDts(dir) {
    for (const ent of fs.readdirSync(dir, {withFileTypes: true})) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        if (ent.name !== 'dist') walkDts(full)
      } else if (ent.name.endsWith('.d.ts')) {
        let txt = fs.readFileSync(full, 'utf8')
        const next = txt
          .replace(/(from\s+['"])(\.\.?\/[^'"]+?)(?<!\.js)(['"])/g, (_, pre, spec, post) => {
            const clean = spec.replace(/\/+$/, '')
            const target = path.resolve(dir, clean)
            if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
              return `${pre}${clean}/index.js${post}`
            }
            return `${pre}${clean}.js${post}`
          })
          .replace(/^\s*\[Symbol\.dispose\]\(\): void;\r?\n/gm, '')
        if (next !== txt) fs.writeFileSync(full, next)
      }
    }
  }
  walkDts(rapierDir)

  const rapierDts = path.join(rapierDir, 'rapier.d.ts')
  let rdts = fs.readFileSync(rapierDts, 'utf8')
  if (!rdts.includes('initRapier')) {
    rdts += '\nexport declare function isRapierReady(): boolean;\nexport declare function initRapier(loadWasm: (imports: Record<string, Record<string, unknown>>) => Promise<Record<string, unknown>> | Record<string, unknown>): Promise<void>;\n'
    fs.writeFileSync(rapierDts, rdts)
  }

  const pkgPath = path.join(rapierDir, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  pkg.sideEffects = false
  pkg.type = 'module'
  pkg.main = './dist/rapier2d.mjs'
  pkg.module = './dist/rapier2d.mjs'
  pkg.exports = {
    '.': {types: './rapier.d.ts', default: './dist/rapier2d.mjs'},
    './rapier_wasm2d_bg.wasm': './rapier_wasm2d_bg.wasm',
  }
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')
}
