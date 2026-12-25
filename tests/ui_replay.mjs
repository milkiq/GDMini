import fs from 'node:fs'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

const paths=['Column','Column/Score','Column/Row','Column/Row/Icon','Column/Row/Action','Column/Row/Muted','Column/Foot']
const steps=JSON.parse(fs.readFileSync(new URL('ui_steps.json',import.meta.url)))
const api=await import(pathToFileURL(process.argv[2]))
const stage=api.instantiateScene(),game=api.createGame(stage),root=api.entryNode(stage)
const nodes=paths.map(path=>root.get_node(path))
const [,score,row,,action,muted]=nodes
const events=[],rows=[]
const vec=v=>[v.x,v.y]
for(const name of ['button_down','toggled','pressed','button_up']){
  action[name].connect((...args)=>events.push([name,...args,action.button_pressed,action.get_draw_mode()]))
}
for(const [event,x,y,pressed] of steps){
  switch(event){
    case 'mount':break
    case 'touch':
    case 'cancel':game.tree.inputEvent({position:{x,y},index:1,pressed,canceled:event==='cancel'});break
    case 'hide':muted.hide();break
    case 'show':muted.show();break
    case 'reverse':row.reverse_sort=true;break
    case 'vocabulary':score.text='Victory!';break
    case 'press':action.press();break
    case 'no_signal':action.set_pressed_no_signal(false);break
    case 'disable':action.disabled=true;break
    case 'enable':action.disabled=false;break
    case 'mode':action.toggle_mode=false;action.action_mode=0;break
    default:throw Error('Unknown UI event')
  }
  const commands=game.frame(1/60)
  assert.ok(commands.some(c=>c.kind==='image'&&c.tint),'Text must draw glyphs')
  const geometry=nodes.map(n=>n.visible?[vec(n.get_minimum_size()),vec(n.get_combined_minimum_size()),
    vec(n.position),vec(n.size),vec(n.global_position)]:null)
  rows.push({event,geometry,text:score.text,taps:root.taps,
    action:[action.button_pressed,action.get_draw_mode(),action.disabled,action.toggle_mode],signals:events.slice()})
}
score.text='Score: 19'
assert.ok(score.get_minimum_size().x>0)
score.text='unplanned \u{1f984}'
assert.throws(()=>game.frame(0),/Unbaked UI text/)
console.log(JSON.stringify({rows,size:[api.config.width,api.config.height]}))
