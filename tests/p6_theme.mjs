import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const work=resolve(process.argv[2]),entry=resolve(work,'themed.mjs')
const oracle=JSON.parse(readFileSync(resolve(work,'theme-probe/.godot/theme.json'),'utf8'))
buildSync({entryPoints:[resolve(work,'theme.mjs')],platform:'neutral',format:'esm',target:'es2020',
  alias:{'@gdmini/engine2d':resolve(process.env.GDMINI_DIST??'dist','index.js')},
  bundle:true,minify:true,outfile:entry})
const api=await import(pathToFileURL(entry))
const root=api.instantiateScene(),sim=api.createGame(root),screen=api.entryNode(root)
const node=name=>screen.get_node(name)
const label=node('Caption'),other=node('Other'),button=node('Inset/Choices/Button2')
assert.equal(button.gdmini_ui.normal.radius,4)
assert.deepEqual(button.gdmini_ui.hover.color.map(x=>Math.round(x*100)),[35,25,80,100])
assert.equal(node('Inset').gdmini_ui.margin_right,14)
assert.equal(node('Inset/Choices').gdmini_ui.separation,3)
assert.equal(label.visible_characters_behavior,1)
assert.equal(label.shortcut_keys_enabled,false)
assert.equal(label.hint_underlined,false)
assert.equal(label.meta_underlined,false)
assert.equal(label.deselect_on_focus_loss_enabled,false)
let index=0
const snapshots=[]
function record(key){
  sim.frame(1/60)
  const row=[key,label.visible_characters,label.visible_ratio,label.get_total_character_count(),label.get_parsed_text(),
    label.gdmini_ui.font.size,other.gdmini_ui.font.size,button.gdmini_ui.font.size,label.layout_mode,
    node('Card/Info').gdmini_ui.font.size,node('Card/Info').text]
  for(const item of [label,node('Inset'),node('Inset/Choices'),button]){
    row.push(item.position.x,item.position.y,item.size.x,item.size.y)
  }
  const ref=oracle[index++]
  for(const [i,v] of row.entries()){
    if(typeof v==='number')assert.ok(Math.abs(v-ref[i])<1e-6,key+' field '+i+' got '+v+' expected '+ref[i])
    else assert.equal(v,ref[i],key+' field '+i)
  }
  const list=[]
  label.drawCommands([1,0,0,1,0,0],list)
  const count=label.visible_characters
  assert.equal(list.length,count===-1?5:count,key)
  snapshots.push(list.map(item=>[item.texture.source,item.offset,item.tint]))
  assert.deepEqual(snapshots.at(-1),snapshots[0].slice(0,list.length))
}
record('start')
label.layout_mode=2
record('explicit')
label.visible_characters=0
record('zero')
label.visible_characters=2
record('typed')
label.visible_ratio=.8
record('ratio')
label.visible_characters=5
record('all')
label.visible_ratio=.2
label.visible_ratio=1
record('reset')
node('Inset/Choices/Button1').hide()
record('hidden')
assert.equal(index,oracle.length)
assert.throws(()=>{label.visible_characters_behavior=4})
console.log('Theme and layout slices:',index,'stable glyph positions, independently styled instances and child margins passed')
