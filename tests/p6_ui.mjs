import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {packageHost} from '../hosts/packages.mjs'

const work=resolve(process.argv[2]), entry=resolve(work,'ui-probe.mjs')
const expected=JSON.parse(readFileSync(resolve(work,'native.json'),'utf8'))
await build({bundle:true,minify:true,platform:'neutral',format:'esm',target:'es2020',outfile:entry,
  alias:{'@gdmini/engine2d':resolve(process.env.GDMINI_DIST??'dist','index.js')},
  stdin:{resolveDir:work,contents:'export * from "./ui_game.mjs"; export {PackageManager, InputEventScreenTouch, InputEventMouseMotion, InputEventMouseButton, Color, TextureRect, Vector2} from "@gdmini/engine2d"'}})
const api=await import(pathToFileURL(entry)),reads=[]
const transport=packageHost({async loadImage(key,path){assert.ok(path.endsWith(key))}},{
  loadSubpackage({success}){success({})},
  getFileSystemManager(){return {readFile({filePath,success}){
    reads.push(filePath)
    success({data:readFileSync(resolve(work,'payload',filePath))})
  }}}
})
const manager=new api.PackageManager(api.packageManifest,transport)
await manager.start()
assert.ok(!reads.some(key=>key.startsWith('packs/')))
const game=api.createGame(undefined,undefined,undefined,undefined,manager)
const commands=game.frame(0)
const root=game.tree.current_scene
const tap=root.get_node('Tap'),copy=root.get_node('Card/Copy'),title=root.get_node('Heading')
const actual={}
for(const path of ['Card','Card/Copy','Tap','Heading','Words']){
  const item=root.get_node(path),min=item.get_minimum_size()
  actual[path]=[item.position.x,item.position.y,item.size.x,item.size.y,min.x,min.y]
}
actual.text=[copy.get_parsed_text(),copy.get_total_character_count(),copy.get_line_count(),copy.get_content_height()]
const draw=node=>{
  const out=[]
  node.drawCommands([1,0,0,1,0,0],out)
  return out
}
const panel=draw(root.get_node('Card'))
assert.equal(panel.length,9)
assert.deepEqual(panel[4].texture.source,[2,3,6,4])
assert.deepEqual([panel[4].size.x,panel[4].size.y],[154,54])
const color=draw(copy)
assert.ok(color.some(cmd=>cmd.tint.r===1&&cmd.tint.g===0&&cmd.tint.b===0))
const outline=draw(title)
assert.ok(outline.some(cmd=>cmd.tint.r===.5&&cmd.tint.g===.25))
assert.ok(outline.some(cmd=>cmd.tint.r===1&&cmd.tint.g===1))
title.add_theme_color_override('font_color',new api.Color(0,1,0,1))
assert.ok(title.has_theme_color_override('font_color'))
assert.ok(draw(title).some(cmd=>cmd.tint.r===0&&cmd.tint.g===1))
title.remove_theme_color_override('font_color')
assert.ok(!title.has_theme_color_override('font_color'))
assert.ok(draw(title).some(cmd=>cmd.tint.r===1&&cmd.tint.g===1))
const item=new api.TextureRect()
item.size=new api.Vector2(60,120)
item.texture=tap.texture_normal
item.reset_size()
assert.deepEqual([item.size.x,item.size.y],[12,12])
assert.ok(commands.length>outline.length+color.length)
let clicks=0
tap.pressed.connect(()=>clicks++)
for(const x of [16,56]){
  for(const pressed of [true,false]){
    game.tree.inputEvent(new api.InputEventScreenTouch(new api.Vector2(x,85),1,pressed))
    const selected=pressed&&x===16?tap.texture_pressed:tap.texture_normal
    assert.equal(draw(tap)[0].texture.asset,selected.asset)
  }
}
actual.clicks=clicks
assert.equal(clicks,1)
const send=event=>game.tree.viewport.guiInput(event)
const mouse=actual.mouse=[]
for(const [signal,label] of [['mouse_entered','in'],['mouse_exited','out'],['button_down','down'],['button_up','up'],['pressed','press']])
  tap[signal].connect(()=>mouse.push(label))
const motion=x=>new api.InputEventMouseMotion(new api.Vector2(x,85),new api.Vector2(1,0))
const button=(pressed,button=1,x=17)=>new api.InputEventMouseButton(new api.Vector2(x,85),button,pressed)
for(const x of [16,17,56]){
  send(motion(x))
  if(x===17){send(button(true));send(button(false))}
}
assert.deepEqual(actual,expected)
assert.equal(clicks,2)
send(button(true,2));send(button(false,2))
assert.equal(clicks,2)
send(button(true));send(motion(56));send(button(false,1,56))
assert.equal(clicks,2)
for(const pressed of [true,false])send(new api.InputEventScreenTouch(new api.Vector2(17,85),2,pressed,false,true))
assert.equal(clicks,2,'emulated touch must not also click')
send(button(true));send(button(false))
assert.equal(clicks,3)
const target=motion(17)
tap.mouse_filter=1
root.mouse_filter=1
assert.equal(send(target),false)
tap.gui_input.connect(event=>{
  assert.equal(event.position.x,5)
  assert.equal(event.global_position.x,17)
  tap.accept_event()
})
assert.equal(send(target),true)
assert.equal(tap.get_draw_mode(),2)
tap.stretch_mode=3
assert.deepEqual([draw(tap)[0].offset.x,draw(tap)[0].offset.y],[18,6])
tap.stretch_mode=1
assert.equal(draw(tap).length,8)
tap.stretch_mode=6
assert.deepEqual(draw(tap)[0].texture.source,[0,3,12,6])
tap.ignore_texture_size=false
assert.equal(tap.get_minimum_size().x,12)
copy.clear()
copy.append_text('Start [color=#00ff00]now[/color]')
assert.equal(copy.get_parsed_text(),'Start now')
copy.text='[url]not supported[/url]'
assert.throws(()=>copy.get_parsed_text(),/BBCode/)
copy.text='Level One'
copy.fit_content=false
copy.autowrap_mode=3
copy.text='Level One Level One Level One'
assert.ok(copy.get_line_count()>1)
const page=await game.tree.resources.preload('res://extra.tscn')
const extra=page.instantiate()
assert.ok(draw(extra).length)
assert.equal(extra.get_node('Subtitle').text,'Only ?')
assert.ok(draw(extra.get_node('Subtitle')).length)
assert.ok(reads.some(key=>key.startsWith('packs/extra/')))
assert.equal(reads.length,new Set(reads).size,'a shared page was read twice')
manager.dispose()
console.log('Stock panel, text metrics, button input and package-local glyph checks passed.')
