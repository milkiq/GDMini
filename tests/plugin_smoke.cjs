// Boot the unmodified Route Lab bundles. Only mini-game SDK calls are emulated.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {brotliDecompressSync} = require('node:zlib')
const driver = process.env.PW_CORE || '../compat/node_modules/playwright-core'
try {
  require.resolve(driver)
} catch {
  throw Error('Plugin startup requires playwright-core. Run npm ci --prefix compat or set PW_CORE.')
}
const {chromium} = require(driver)
const origin = 'https://gdmini.test'
const sdkNames = {browser: null, douyin: 'tt', wechat: 'wx', taptap: 'tap'}

function observe(sdkName) {
  const state = window.smoke = {frames: 0, wasm: false, errors: []}
  addEventListener('error', e => state.errors.push(e.message))
  addEventListener('unhandledrejection', e => state.errors.push(String(e.reason)))
  const report = console.error.bind(console)
  console.error = (...args) => {
    state.errors.push(args.map(String).join(' '))
    report(...args)
  }
  const raf = requestAnimationFrame.bind(window)
  window.requestAnimationFrame = fn => raf(time => {
    fn(time)
    if (++state.frames !== 3) return
    const gl = document.querySelector('canvas')?.getContext('webgl2')
    if (!gl || gl.isContextLost()) throw Error('No WebGL2 surface')
    // Read before compositing clears the drawing buffer. A blank canvas is not a pass.
    const {drawingBufferWidth: w, drawingBufferHeight: h} = gl
    const pixels = new Uint8Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    const colors = new Uint32Array(pixels.buffer)
    if (gl.getError() || !colors.some(c => c !== colors[0])) throw Error('No rendered Route Lab frame')
    state.presented = true
  })
  if (!sdkName) return
  let first = true
  const info = () => ({windowWidth: innerWidth, windowHeight: innerHeight, pixelRatio: devicePixelRatio})
  const sdk = window[sdkName] = {
    getWindowInfo: info, getSystemInfoSync: info,
    createImage: () => new Image(),
    createCanvas() {
      if (!first) return document.createElement('canvas')
      first = false
      return document.querySelector('canvas')
    }
  }
  for (const name of ['Hide', 'Show', 'WindowResize', 'TouchStart', 'TouchEnd', 'TouchMove', 'TouchCancel'])
    sdk['on' + name] = () => {}
  if (sdkName === 'wx') {
    window.WXWebAssembly = {
      async instantiate(file, imports) {
        const response = await fetch(file, {headers: {'x-wx-wasm': '1'}})
        if (!response.ok) throw Error('Cannot read ' + file)
        const result = await WebAssembly.instantiate(await response.arrayBuffer(), imports)
        state.wasm = true
        return result
      }
    }
  }
}

async function boot(browser, root, target) {
  const page = await browser.newPage({viewport: {width: 800, height: 448}, hasTouch: true, serviceWorkers: 'block'})
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  try {
    await page.addInitScript(observe, sdkNames[target])
    await page.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      const name = url.pathname.slice(1)
      if (url.origin !== origin || !/^(?:index\.html|game\.js|assets\/[\da-f]{64}\.png|rapier_wasm2d_bg\.wasm(?:\.br)?)$/.test(name)) {
        errors.push(url.href)
        return route.abort()
      }
      if (name === 'index.html' && target !== 'browser')
        return route.fulfill({contentType: 'text/html', body: '<canvas></canvas><script src="game.js"></script>'})
      const file = path.join(root, target, name)
      if (!fs.existsSync(file)) {
        errors.push('Missing ' + file)
        return route.abort()
      }
      // WXWebAssembly understands Brotli files. Keep ordinary requests byte-for-byte intact.
      if (name.endsWith('.wasm.br') && request.headers()['x-wx-wasm'] === '1')
        return route.fulfill({body: brotliDecompressSync(fs.readFileSync(file)), contentType: 'application/wasm'})
      return route.fulfill({path: file})
    })
    await page.goto(origin + '/index.html')
    await page.waitForFunction(() => window.smoke.presented || window.smoke.errors.length, null,
      {polling: 25, timeout: 20000})
    const state = await page.evaluate(() => window.smoke)
    assert.deepEqual([...errors, ...state.errors], [], target + ' startup errors')
    assert.equal(state.presented, true)
    assert.equal(state.wasm, target === 'wechat', target + ' Rapier Wasm initialization')
    console.log('[smoke]', target, 'rendered', state.frames, 'frames, Wasm:', state.wasm)
  } catch (error) {
    throw Error(target + ' startup failed: ' + [...errors, error.message].join('\n'), {cause: error})
  } finally {
    await page.close()
  }
}

async function main() {
  const executablePath = process.env.CHROME || (process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined)
  const browser = await chromium.launch({headless: true, executablePath,
    args: ['--disable-background-networking', '--enable-unsafe-swiftshader', '--use-angle=swiftshader']})
  try {
    console.log('[smoke] Chromium', browser.version())
    for (const target of Object.keys(sdkNames)) await boot(browser, process.argv[2], target)
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
