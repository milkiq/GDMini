import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const [gameFile,out]=process.argv.slice(2)
const api=await import(pathToFileURL(gameFile).href)
const stage=api.instantiateScene(),world=api.entryNode(stage),{tree}=api.createGame(stage)
const a=world.get_node('A'),b=world.get_node('B'),pin=world.get_node('Pin')
const path=n=>n?n.get_path():''
const rows=[]
function record(id){
  const group=tree.get_nodes_in_group('track').map(path),point=b.global_position
  rows.push({id,order:group,count:world.marked(),first:path(world.first()),
    groupSize:tree.get_node_count_in_group('track'),present:tree.has_group('track'),
    world:path(world.anchor()),a:path(a.anchor()),b:path(b.anchor()),inside:path(world.other()),
    parent:path(b.find_parent('Wor?d')),firstPin:path(world.find_child('Pi*')),
    direct:path(world.find_child('Pi?',false)),up:a.get_path_to(pin,true),
    relative:a.anchor().get_path_to(b.anchor()),owner:path(b.owner),
    index:b.get_index(),position:[point.x,point.y],local:[b.position.x,b.position.y],
    both:tree.get_node_count_in_group('branch'),scope:a.anchor().get_node('%Pin')===a.anchor()})
}
record('start')
world.move()
record('move')
world.drop()
record('drop')
world.shift()
record('reparent')
b.reparent(world,false)
record('local')
a.name='Renamed'
record('rename')
const loose=new stage.constructor()
loose.name='Loose'
world.add_child(loose)
loose.add_to_group('track')
rows.push({id:'unowned',search:path(world.find_child('Loose')),present:path(world.find_child('Loose',true,false)),
  count:world.marked()})
loose.owner=world
loose.unique_name_in_owner=true
rows.push({id:'claim',search:path(world.find_child('Loose')),unique:path(world.get_node_or_null('%Loose')),
  valid:world.has_node('%Loose')})
loose.name='Changed'
rows.push({id:'rename-unique',old:world.has_node('%Loose'),new:world.has_node('%Changed')})
world.remove_child(loose)
rows.push({id:'detach',owner:loose.owner===null,member:loose.is_in_group('track'),
  count:world.marked(),valid:world.has_node('%Changed')})
writeFileSync(out,JSON.stringify(rows,null,2)+'\n')
assert.throws(()=>loose.set_owner(world),/ancestor/)
assert.throws(()=>world.move_child(a,20),RangeError)
assert.throws(()=>a.reparent(a.anchor()),/Invalid reparent/)
const stale=tree.get_nodes_in_group('track')
stale.length=0
assert.ok(tree.has_group('track'))
const second=api.instantiateScene()
const other=api.createGame(second).tree
assert.notEqual(other.get_first_node_in_group('track'),tree.get_first_node_in_group('track'))
assert.equal(other.get_node_count_in_group('track'),5)
