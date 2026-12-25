import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import defines from '../build/defines.cjs'
import {packageHost} from '../hosts/packages.mjs'

const work=resolve(process.argv[2])
const expected=JSON.parse(readFileSync(resolve(work,'probe/.godot/rows.json'),'utf8'))
for(const mode of ['single','late']){
  const plan=JSON.parse(readFileSync(resolve(work,mode+'.json'),'utf8'))
  const entry=resolve(work,mode+'-run.mjs')
  buildSync({stdin:{contents:"export * from './"+mode+".mjs';export {PackageManager} from '@gdmini/engine2d'",resolveDir:work},
    platform:'neutral',format:'esm',target:'es2020',alias:{'@gdmini/engine2d':resolve(process.env.GDMINI_DIST??'dist','index.js')},
    bundle:true,minify:true,outfile:entry,define:defines(work,plan,'douyin','webgl2')})
  const api=await import(pathToFileURL(entry))
  let manager
  if(mode==='late'){
    const sdk={loadSubpackage({success}){success({})},getFileSystemManager:()=>({
      readFile({filePath,success}){success({data:readFileSync(resolve(work,'payload',filePath))})}
    })}
    manager=new api.PackageManager(api.packageManifest,packageHost({async loadImage(){},releaseImage(){}},sdk))
    await manager.start()
  }
  const game=api.createGame(undefined,undefined,undefined,undefined,manager)
  const menu=game.tree.current_scene
  let index=0
  function snapshot(b){
    const size=b.get_minimum_size()
    assert.deepEqual([b.name,b.text,b.focus_mode,b.disabled,b.toggle_mode,b.button_pressed,size.x,size.y],expected[index++])
    assert.ok(b.gdmini_ui.font.runs['|'+b.text])
    assert.ok(game.frame(0).some(c=>c.kind==='sprite'||c.kind==='image'))
  }
  const first=menu.make_choice()
  snapshot(first);menu.toggle(first);snapshot(first)
  const path='res://bonus.tscn'
  const scene=manager?await game.tree.resources.preload(path):game.tree.resources.load(path)
  const bonus=scene.instantiate()
  bonus.name='Later'
  menu.add_child(bonus)
  const extra=bonus.make_choice()
  snapshot(extra);bonus.toggle(extra);snapshot(extra)
  assert.equal(index,expected.length)
  if(manager){
    bonus.remove_child(extra)
    menu.get_parent().add_child(extra)
    bonus.queue_free();game.tree.process(0)
    manager.lowMemory();manager.endFrame()
    assert.equal(manager.ready('extras'),true)
    assert.equal(manager.snapshot().extras.users,1)
    extra.queue_free();game.tree.process(0);manager.endFrame()
    assert.equal(manager.ready('extras'),false)
  }
}
console.log('Button.new in projects without serialized text controls matches stock in both package modes.')
