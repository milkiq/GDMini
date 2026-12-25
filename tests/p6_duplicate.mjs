import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import defines from '../build/defines.cjs'

const work=resolve(process.argv[2]),entry=resolve(work,'duplicate-run.mjs')
const oracle=JSON.parse(readFileSync(resolve(work,'probe/.godot/rows.json'),'utf8'))
const plan=JSON.parse(readFileSync(resolve(work,'plan.json'),'utf8'))
const engine=resolve(process.env.GDMINI_DIST??'dist','index.js')
const args={platform:'neutral',format:'esm',target:'es2020',bundle:true,minify:true,alias:{'@gdmini/engine2d':engine}}
buildSync({...args,stdin:{contents:"export * from './duplicate.mjs';export {methodCallable,gdBind,gdUnbind,Control} from '@gdmini/engine2d'",resolveDir:work},
  outfile:entry,define:defines(work,plan,'browser','webgl2')})
const api=await import(pathToFileURL(entry))
const sim=api.createGame(),screen=sim.tree.current_scene,item=screen.prototype_view
const method=api.methodCallable
let position=0
function snapshot(tag,node,view){
  const b=node.get_child(0)
  const row=[tag,node.name,b.name,node.action===b,node.external===view,
    node.is_in_group('authored'),node.is_in_group('later'),b.is_in_group('cta'),
    b.is_in_group('live'),node.owner===view,b.owner===view,b.unique_name_in_owner,
    node.visible,node.offset_left,b.text,b.disabled,node.score,node.fresh,node.get_meta('rank',0),
    node.get_meta('extra',0),node.ready_count,node.count,node.late_count,node.transient,view.accepted]
  assert.deepEqual(row,oracle[position++],tag)
}
item.add_to_group('later')
item.action.add_to_group('live')
item.action.pressed.connect(method(item,'choose_once'),6)
item.action.pressed.connect(method(item,'private_choice'))
item.set_meta('extra',12)
item.score=21;item.fresh=86;item.action.text='NOW';item.action.disabled=true;item.offset_left=18
snapshot('source',item,screen)
const panel=screen.make_panel()
snapshot('recreated',panel.prototype_view,panel)
panel.name='Other'
screen.get_parent().add_child(panel)
panel.prototype_view.action.pressed.emit()
snapshot('recreated pressed',panel.prototype_view,panel)
const copy=screen.make_option()
snapshot('copy',copy,screen)
copy.name='Option'
copy.show()
screen.add_child(copy)
snapshot('mounted',copy,screen)
copy.action.pressed.emit()
snapshot('copy pressed',copy,screen)
copy.action.pressed.emit()
snapshot('copy pressed again',copy,screen)
snapshot('source untouched',item,screen)
const next=copy.duplicate()
snapshot('copy after one shot',next,screen)
next.name='Next'
screen.add_child(next)
next.action.pressed.emit()
snapshot('next pressed',next,screen)
item.action.pressed.emit()
snapshot('source pressed',item,screen)
copy.action.pressed.disconnect(method(copy,'choose'))
const detached=copy.duplicate(7)
detached.name='Detached'
screen.add_child(detached)
detached.action.pressed.emit()
snapshot('copy after disconnect',detached,screen)
assert.equal(position,oracle.length)
assert.equal(copy.action.gdmini_ui.font,item.action.gdmini_ui.font)
assert.ok(copy.action.gdmini_ui.font)
assert.notEqual(next.action,copy.action)
assert.throws(()=>item.duplicate(0),/NODE_DUPLICATE_FLAGS/)
assert.throws(()=>new api.Control().duplicate(),/NODE_DUPLICATE_TEMPLATE/)
item.set_meta('values',new Map([['list',[1,2,3]]]))
item.set_meta('target',item.action)
const nested=item.duplicate(7)
nested.get_meta('values').get('list')[0]=42
assert.equal(item.get_meta('values').get('list')[0],1)
assert.equal(nested.get_meta('target'),nested.action)
item.action.pressed.connect(api.gdBind(method(item,'set_meta'),'bound',88),2)
const bound=item.duplicate(7)
bound.action.pressed.emit()
assert.equal(bound.get_meta('bound'),88)
assert.equal(item.has_meta('bound'),false)
item.action.pressed.connect(api.gdBind(api.gdUnbind(method(item,'show'),1),'unused'),2)
const chain=item.duplicate(7)
chain.action.pressed.emit()
assert.equal(chain.visible,true)
assert.equal(item.visible,false)
item.set_meta('nodes',[item.action])
assert.throws(()=>item.duplicate(7),/NODE_DUPLICATE_ARRAY/)
item.remove_meta('nodes')
const dynamic=new api.Control()
item.add_child(dynamic)
assert.throws(()=>item.duplicate(7),/NODE_DUPLICATE_TEMPLATE/)
item.remove_child(dynamic)
panel.prototype_view.name='Changed'
assert.throws(()=>panel.duplicate(),/NODE_DUPLICATE_SCENE/)
const trimmed=buildSync({...args,stdin:{contents:"export {instantiate,Node,Signal} from '@gdmini/engine2d'",resolveDir:work},
  write:false,define:defines(work,{features:[],actions:{}},'douyin','webgl2')}).outputFiles[0].text
assert.doesNotMatch(trimmed,/NODE_DUPLICATE_|duplicateFactory|liveSlots|retainDuplicates/)
console.log(position+' native Node.duplicate slices, callable binding, nested storage, typed failures and feature trimming.')
