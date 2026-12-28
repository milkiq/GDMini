import test from 'node:test'
import assert from 'node:assert/strict'
import {Control,Node2D,PackedScene,SceneTree,TileMap,TileMapLayer,TileSet,
  TileSetScenesCollectionSource,Vector2,Vector2i,Viewport2D} from '@gdmini/engine2d'

const v=(x=0,y=0)=>new Vector2(x,y),cell=(x=0,y=0)=>new Vector2i(x,y)
const scene=(ctor=Node2D)=>new PackedScene('',()=>{
  const root=new ctor()
  root.name='Token';root.position=v(3,5)
  return root
})
function stage(layer=new TileMapLayer()){
  const root=new Node2D(),tree=new SceneTree(60)
  const set=new TileSet(),source=new TileSetScenesCollectionSource()
  source.create_scene_tile(scene())
  set.add_source(source,4)
  layer.tile_set=set
  root.add_child(layer)
  return {tree,root,set,source,layer}
}

test('source index order, next IDs, empty placeholders and moving a collection between sets',()=>{
  const a=new TileSet(),b=new TileSet(),source=new TileSetScenesCollectionSource()
  assert.equal(source.get_scene_tiles_count(),0)
  assert.equal(source.get_tiles_count(),1)
  assert.deepEqual(source.get_tile_id(0),cell())
  assert.equal(source.get_next_scene_tile_id(),1)
  const packed=scene()
  assert.equal(source.create_scene_tile(packed),1)
  assert.equal(source.create_scene_tile(null,0),0)
  assert.equal(source.create_scene_tile(packed,0),-1)
  assert.equal(source.get_scene_tile_id(0),0)
  assert.equal(source.get_scene_tile_scene(4097),packed)
  source.set_scene_tile_id(1,7)
  source.set_scene_tile_display_placeholder(7,true)
  assert.equal(source.get_scene_tile_display_placeholder(8199),true)
  assert.equal(source.get_next_scene_tile_id(),2)
  assert.equal(a.add_source(source),0)
  assert.equal(b.add_source(source,3),3)
  assert.equal(a.has_source(0),false)
  assert.equal(b.get_source(3),source)
  assert.equal(a.get_next_source_id(),1)
})

test('deferred instantiation coalesces edits, preserves unmodified siblings and releases queued children',()=>{
  const {layer,tree,root,source}=stage()
  const a=cell(),b=cell(1,0)
  layer.set_cell(a,4,cell(),1)
  layer.set_cell(b,4,cell(),1)
  tree.mount(root)
  assert.equal(layer.get_child_count(),0)
  tree.process(.016)
  assert.equal(layer.get_child_count(),2)
  const first=layer.get_child(0),second=layer.get_child(1)
  assert.notEqual(first,second)
  layer.set_cell(a,4,cell(),4097)
  layer.set_cell(a,4,cell(),16385)
  layer.update_internals()
  assert.equal(first.is_queued_for_deletion(),true)
  assert.equal(second.is_queued_for_deletion(),false)
  assert.equal(layer.get_child_count(),3)
  assert.deepEqual(layer.get_child(2).position,v(13,11))
  tree.process(.016)
  assert.equal(layer.get_child_count(),2)
  assert.equal(layer.get_child(0),second)
  layer.visible=false
  tree.process(.016)
  assert.equal(layer.get_child(0),second)
  source.remove_scene_tile(1)
  tree.process(.016)
  assert.equal(layer.get_child_count(),0)
  assert.equal(layer.get_used_cells().length,2)
  layer.fix_invalid_tiles()
  assert.equal(layer.get_used_cells().length,0)
})

test('atlas cells keep their images and physics while scene cells create Control roots',()=>{
  const set=new TileSet({size:[16,16],clip:false,physics:[[1,1]],sources:[{
    id:3,margins:[0,0],separation:[0,0],region:[16,16],padding:false,tiles:[
      {coords:[0,0],span:[1,1],alternatives:[{id:0,rects:[[-8,-8,16,16,0]]}]}
    ]}]},[{asset:'tiles',width:16,height:16}])
  const layer=new TileMapLayer(),tree=new SceneTree(60,{viewport:new Viewport2D(320,180)})
  const collection=new TileSetScenesCollectionSource()
  collection.create_scene_tile(scene(Control))
  set.add_source(collection,2)
  layer.tile_set=set
  layer.set_cell(cell(),3,cell(),0)
  layer.set_cell(cell(2,3),2,cell(),20481)
  tree.mount(layer);layer.update_internals()
  assert.deepEqual(layer.get_child(0).position,v(43,61))
  assert.equal(layer.get_cell_tile_data(cell(2,3)),null)
  assert.equal(layer.staticRectangles().length,1)
  const commands=[]
  layer.drawCommands([1,0,0,1,0,0],commands)
  assert.equal(commands.length,1)
  assert.equal(commands[0].texture.asset,'tiles')
  set.tile_size=cell(20,10)
  tree.process(.016)
  assert.deepEqual(layer.get_child(0).position,v(53,40))
  assert.equal(layer.staticRectangles()[0].x,2)
})

test('compatibility TileMap owns instances directly and removes only the deleted layer',()=>{
  const {layer:map,tree,root}=stage(new TileMap())
  map.add_layer(-1)
  map.set_cell(0,cell(),4,cell(),1)
  map.set_cell(1,cell(2,0),4,cell(),1)
  tree.mount(root);map.update_internals()
  assert.equal(map.get_child_count(),2)
  const remaining=map.get_child(1)
  assert.equal(remaining.get_parent(),map)
  map.remove_layer(0)
  tree.process(.016)
  assert.equal(map.get_child_count(),1)
  assert.equal(map.get_child(0),remaining)
  root.remove_child(map)
  assert.equal(remaining.is_queued_for_deletion(),true)
  root.add_child(map)
  tree.process(.016)
  assert.equal(map.get_child_count(),1)
  assert.notEqual(map.get_child(0),remaining)
})
