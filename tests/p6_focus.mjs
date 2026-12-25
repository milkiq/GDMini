import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import defines from '../build/defines.cjs'

const work=resolve(process.argv[2]),entry=resolve(work,'focus-run.mjs')
const [expected,keys]=JSON.parse(readFileSync(resolve(work,'focus-probe/.godot/focus.json'),'utf8'))
const plan=JSON.parse(readFileSync(resolve(work,'plan.json'),'utf8'))
const engine=resolve(process.env.GDMINI_DIST??'dist','index.js')
let baseline
for(const mode of ['display','touch','mouse_input','ui_colors','module']){
  const routed=mode!=='display'&&mode!=='ui_colors',hover=mode==='mouse_input',module=mode==='module'
  const features=[{id:'control'},{id:'color_rect'}]
  if(!module&&mode!=='display')features.push({id:mode})
  const target=resolve(work,mode+'.mjs')
  buildSync({
    stdin:{contents:"export {Control,ColorRect,Game,Viewport2D,Vector2,InputEventScreenTouch} from '@gdmini/engine2d'",resolveDir:work},
    platform:'neutral',format:'esm',target:'es2020',alias:{'@gdmini/engine2d':engine},
    bundle:true,minify:true,outfile:target,define:defines(work,{features,actions:{}},module?'module':'browser','canvas2d')
  })
  const output=readFileSync(target,'utf8')
  assert.equal(output.includes('nativeGuiInput'),routed,mode)
  assert.doesNotMatch(output,/ui_focus_prev|focus_neighbor_|focus_mode|grab_focus|guiFocusLost/)
  assert.equal(output.includes('mouse_entered'),hover,mode)
  assert.equal(output.includes('add_theme_color_override'),module||mode==='ui_colors',mode)
  const g=await import(pathToFileURL(target))
  const root=new g.Control(),tile=new g.ColorRect(),v=(x,y)=>new g.Vector2(x,y)
  root.size=v(180,90);tile.size=v(64,32);root.add_child(tile)
  const game=new g.Game(root,60,{viewport:new g.Viewport2D(180,90)})
  assert.equal(!!game.viewport.guiInput,routed)
  const states=[]
  function capture(){states.push([tile.get_rect(),tile.get_global_rect(),tile.is_visible_in_tree(),game.frame(0)])}
  capture()
  tile.position=v(17.25,12.5);root.scale=v(.5,.75);capture()
  if(routed){
    const calls=[]
    root.gui_input.connect(()=>calls.push('root'))
    tile.gui_input.connect(()=>calls.push('tile'))
    game.tree.inputEvent(new g.InputEventScreenTouch(v(12,12),1,true))
    assert.deepEqual(calls,['tile'],mode)
    tile.mouse_filter=1
    game.tree.inputEvent(new g.InputEventScreenTouch(v(12,12),1,false))
    assert.deepEqual(calls,['tile','tile','root'],mode)
    tile.mouse_filter=0
  }
  root.hide();capture();root.show();capture()
  root.remove_child(tile);capture();root.add_child(tile);capture()
  const current=JSON.parse(JSON.stringify(states))
  if(!baseline)baseline=current
  else assert.deepEqual(current,baseline,mode)
}
for(const id of ['picking','gui_focus','ui_button','gui_router','viewports','subviewports','event_actions']){
  assert.equal(defines(work,{features:[{id}],actions:{}},'douyin','webgl2').GDMINI_GUI_ROUTER,'true')
}
buildSync({stdin:{contents:"export * from './focus.mjs';export {InputEventKey} from '@gdmini/engine2d'",resolveDir:work},platform:'neutral',format:'esm',target:'es2020',
  alias:{'@gdmini/engine2d':engine},
  bundle:true,minify:true,outfile:entry,define:defines(work,plan,'browser','webgl2')})
const api=await import(pathToFileURL(entry))
const sim=api.createGame(),screen=sim.tree.current_scene
const a=screen.get_node('Left'),b=screen.get_node('Right'),root=screen.get_viewport()
const events=[],rows=[]
const who=()=>root.gui_get_focus_owner()?.name??'-'
function record(key){
  const row=[key,who(),a.focus_mode,a.has_focus(),a.has_focus(true),b.focus_mode,b.has_focus(),b.has_focus(true),
    screen.visible_count,screen.hidden_count,screen.is_left_focused(),events.splice(0)]
  assert.deepEqual(row,expected[rows.length],key)
  rows.push(row)
}
a.focus_entered.connect(()=>events.push('A+'+who()))
a.focus_exited.connect(()=>events.push('A-'+who()))
b.focus_entered.connect(()=>events.push('B+'+who()))
b.focus_exited.connect(()=>events.push('B-'+who()))
b.visibility_changed.connect(()=>events.push('visible B '+who()))
b.hidden.connect(()=>events.push('hidden B '+who()))
b.get_node('Child').visibility_changed.connect(()=>events.push('visible child '+who()))
b.get_node('Opaque/Separate').visibility_changed.connect(()=>events.push('visible separate '+who()))
root.gui_focus_changed.connect(c=>events.push('V'+c.name+who()))
events.push(screen.color_probe())
record('start')
screen.focus_left()
record('grab')
a.grab_focus(true)
record('same')
b.grab_focus(true)
record('hidden-focus')
b.grab_focus()
record('show-focus')
a.release_focus()
record('unrelated-release')
b.release_focus()
record('released')
a.grab_focus()
a.focus_mode=0
record('disabled')
b.grab_focus()
b.hide()
record('hidden')
b.show()
record('shown')
a.focus_mode=1
a.grab_focus()
record('click')
root.gui_release_focus()
record('viewport-release')
b.grab_focus()
screen.hide()
record('hidden-parent')
b.hide()
record('hidden-property')
screen.show()
record('hidden-descendant')
b.show()
record('shown-descendant')
b.grab_focus()
screen.remove_child(b)
screen.add_child(b)
record('reattach')
a.focus_mode=2
a.gui_input.connect(e=>{if(e instanceof api.InputEventKey){
  events.push('A key')
  if(e.keycode===keys.find(([tag])=>tag==='consume')[1])a.accept_event()
}})
b.gui_input.connect(e=>{if(e instanceof api.InputEventKey)events.push('B key')})
b.button_down.connect(()=>events.push('down'))
b.pressed.connect(()=>events.push('pressed'))
b.button_up.connect(()=>events.push('up'))
screen.gui_input.connect(e=>{if(e instanceof api.InputEventKey)events.push('parent key')})
for(const [tag,code,down,echo,shift] of keys){
  sim.tree.inputEvent(new api.InputEventKey(code,code,down,{shift},echo))
  events.push(['key',sim.tree.viewport.is_input_handled(),b.button_pressed])
  record(tag)
}
assert.equal(rows.length,expected.length)
assert.throws(()=>{a.focus_mode=4})
console.log('Per-viewport focus and visibility event slices:',rows.length)
console.log('Display, touch, mouse, theme and module builds agree on layout, visibility and rendering.')
