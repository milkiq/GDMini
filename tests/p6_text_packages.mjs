import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import defines from '../build/defines.cjs'
import {packageHost} from '../hosts/packages.mjs'

const work=resolve(process.argv[2]),entry=resolve(work,'late-run.mjs')
const plan=JSON.parse(readFileSync(resolve(work,'late-plan.json'),'utf8'))
const engine=resolve(process.env.GDMINI_DIST??'dist','index.js')
buildSync({
  stdin:{contents:"export * from './late.mjs';export {PackageManager,ResourceNotReady} from '@gdmini/engine2d'",resolveDir:work},
  platform:'neutral',format:'esm',target:'es2020',alias:{'@gdmini/engine2d':engine},
  bundle:true,minify:true,outfile:entry,define:defines(work,plan,'douyin','webgl2')
})
assert.doesNotMatch(readFileSync(entry,'utf8'),/Moon Grove|unpublished/)
const api=await import(pathToFileURL(entry))
const first='res://bonus.tres',other='res://mirror.tres'
const events=[]
let corrupt=true
const sdk={
  loadSubpackage({name,success}){events.push(name);success({})},
  getFileSystemManager:()=>({
    readFile({filePath,success}){
      events.push(filePath)
      const bytes=readFileSync(resolve(work,'payload',filePath))
      if(corrupt&&filePath.startsWith('packs/night/'))bytes[0]^=1
      success({data:bytes})
    }
  })
}
const host={async loadImage(){},releaseImage(){}}
const manager=new api.PackageManager(api.packageManifest,packageHost(host,sdk))
await manager.start()
const game=api.createGame(undefined,undefined,undefined,undefined,manager)
const resources=game.tree.resources
const home=resources.load('res://copy.tres')
assert.equal(home.heading,'Atlas')
assert.ok(events.every(e=>!e.startsWith('packs/')&&e!=='night'))
assert.throws(()=>resources.load(first),api.ResourceNotReady)
await assert.rejects(resources.preload(first),/checksum mismatch/)
assert.equal(manager.snapshot().night.users,0)
assert.equal(resources.has_cached(first),false)
assert.equal(resources.load('res://copy.tres'),home)
corrupt=false
const [a,b]=await Promise.all([resources.preload(first),resources.preload(other)])
assert.equal(a.heading,'Moon Grove')
assert.notEqual(a,b)
assert.equal(a.entries.get('first').get('revision'),'unpublished')
a.entries.get('first').set('revision','updated')
assert.equal(resources.load(first).entries.get('first').get('revision'),'updated')
assert.equal(b.entries.get('first').get('revision'),'unpublished')
resources.release(first);manager.lowMemory();manager.endFrame()
assert.equal(manager.ready('night'),true)
resources.release(other);manager.endFrame()
assert.equal(manager.ready('night'),false)
assert.equal(resources.has_cached(first),false)
const again=await resources.preload(first)
assert.notEqual(again,a)
assert.equal(again.entries.get('first').get('revision'),'unpublished')
assert.equal(events.filter(e=>e==='night').length,3)
assert.equal(events.filter(e=>e.startsWith('packs/night/')).length,3)
manager.dispose()
assert.equal(resources.has_cached(first),false)
assert.equal(manager.snapshot().night.users,0)
assert.throws(()=>resources.load(first),api.ResourceNotReady)
console.log('Compiled asset packages: cold exclusion, CRC retry, shared bytes, independent Maps, reload, teardown.')
