import test from 'node:test'
import assert from 'node:assert/strict'
import {Node,Node2D,Vector2,SceneTree,MultiplayerPeer,MultiplayerSpawner,
  MultiplayerSynchronizer,SceneReplicationConfig} from '@gdmini/engine2d'

class Wire extends MultiplayerPeer {
  sent=[]
  get_connection_status(){return 2}
  get_unique_id(){return this.self}
  get_packet_peer(){return this.from}
  put_packet(data){
    this.sent.push({target:this.target,mode:this.transfer_mode,channel:this.transfer_channel,data:data.slice()})
    return 0
  }
}
function side(id=1,lookup){
  const tree=new SceneTree(),root=new Node(),actors=new Node(),spawner=new MultiplayerSpawner(lookup)
  root.name='root';actors.name='Actors';spawner.name='Spawner'
  spawner.spawn_path='../Actors'
  root.add_child(actors);root.add_child(spawner);tree.mount(root)
  const api=spawner.multiplayer,wire=new Wire()
  wire.self=id;wire.from=id===1?2:1
  api.multiplayer_peer=wire
  wire.peer_connected.emit(wire.from)
  wire.sent=[]
  const events=[]
  spawner.spawned.connect(node=>events.push(['spawn',node.name,node.get_parent()===actors,node.is_node_ready()]))
  spawner.despawned.connect(node=>events.push(['despawn',node.name,node.get_parent()===null,node.is_queued_for_deletion()]))
  const feed=packets=>{
    for(const p of packets)wire.pushPacket(Uint8Array.from(p))
    api.poll()
  }
  function drain(){return wire.sent.splice(0).map(p=>p.data)}
  return {tree,root,actors,spawner,wire,api,events,feed,drain}
}

function actor(name,ready){
  const n=new Node2D()
  n.name=name
  const sync=new MultiplayerSynchronizer()
  sync.name='Sync'
  const cfg=new SceneReplicationConfig()
  cfg.add_property(':position')
  sync.replication_config=cfg
  n.add_child(sync)
  if(ready)n.ready.connect(()=>ready.push(n.position.x))
  return n
}

test('custom spawn reserves readable names, respects limits and releases local tracking',()=>{
  const a=side(),b=side(2)
  a.spawner.spawn_function=b.spawner.spawn_function=name=>actor(name)
  assert.equal(b.spawner.spawn('Unit'),null)
  a.spawner.spawn_limit=2
  const first=a.spawner.spawn('Unit'),second=a.spawner.spawn('Unit')
  assert.deepEqual([first.name,second.name],['Unit','Unit2'])
  assert.equal(a.spawner.spawn('third'),null)
  second.free()
  assert.equal(a.spawner.spawn('Unit').name,'Unit2')
  assert.deepEqual(a.events,[])
  assert.equal(a.spawner.spawn(first),null)
  a.actors.remove_child(first)
  a.spawner.spawn_function=()=>a.root
  assert.equal(a.spawner.spawn(null),null)
  assert.equal(a.actors.get_child_count(),1)
})

test('spawn snapshots precede ready, dynamic IDs synchronize changes, despawn removes the same instance',()=>{
  const a=side(),b=side(2),ready=[]
  a.spawner.spawn_function=data=>{
    const n=actor(data.get('key'))
    n.position=new Vector2(5,8)
    return n
  }
  b.spawner.spawn_function=data=>actor(data.get('key'),ready)
  const local=a.spawner.spawn(new Map([['key','Item']]))
  local.position=new Vector2(7,18)
  a.api.poll()
  const packets=a.drain()
  assert.deepEqual(packets.map(p=>p[0]),[1,4,6])
  assert.equal(packets[1][1],255)
  assert.equal(packets[2][6]&128,0)
  b.feed(packets)
  const remote=b.actors.get_node('Item')
  assert.deepEqual(remote.position,local.position)
  assert.deepEqual(ready,[5])
  assert.deepEqual(b.events,[['spawn','Item',true,true]])
  local.position=new Vector2(18,1)
  a.feed(b.drain())
  const next=a.drain()
  assert.deepEqual(next.map(p=>p[0]),[6])
  b.feed(next)
  assert.deepEqual(remote.position,local.position)
  local.free()
  a.api.poll()
  const gone=a.drain()
  assert.deepEqual(gone.map(p=>p[0]),[5])
  b.feed([...gone,...next,...gone])
  assert.equal(b.actors.get_child_count(),0)
  assert.deepEqual(b.events[1],['despawn','Item',true,true])
  assert.equal(b.events.length,2)
})

test('scene index replication is local, scoped and visibility-driven',()=>{
  const path='res://item.tscn'
  const a=side(),b=side(2,p=>{assert.equal(p,path);return actor('Template')})
  for(const s of [a,b])s.spawner.add_spawnable_scene(path)
  const local=actor('Item')
  local.scene_file_path=path
  a.actors.add_child(local,true)
  a.api.poll()
  const packets=a.drain()
  assert.equal(packets[1][1],0)
  b.feed(packets)
  assert.equal(b.actors.get_child_count(),1)
  local.get_node('Sync').public_visibility=false
  a.api.poll()
  b.feed(a.drain())
  assert.equal(b.actors.get_child_count(),0)
  local.position=new Vector2(12,4)
  local.get_node('Sync').set_visibility_for(2,true)
  a.api.poll()
  b.feed(a.drain())
  assert.deepEqual(b.actors.get_node('Item').position,local.position)
  assert.deepEqual(b.events.map(row=>row[0]),['spawn','despawn','spawn'])
  b.wire.peer_disconnected.emit(1)
  assert.equal(b.actors.get_node('Item').is_queued_for_deletion(),true)
})

test('invalid paths, peer IDs, scene IDs, names, sync counts, state and trailing data never enter the tree',()=>{
  const a=side(),b=side(2)
  a.spawner.spawn_function=b.spawner.spawn_function=()=>actor('Unit')
  a.spawner.spawn('x')
  a.api.poll()
  const [route,spawn]=a.drain()
  b.feed([spawn])
  assert.equal(b.actors.get_child_count(),0)
  b.feed([route])
  const changed=(offset,value)=>{const p=spawn.slice();p[offset]=value;return p}
  b.feed([spawn.slice(0,12),changed(1,0),changed(2,88),changed(6,0),changed(10,255),
          changed(14,0),changed(18,spawn[6]),changed(22,47),changed(26,43),
          changed(27,255),spawn.slice(0,-1),[...spawn,0]])
  assert.equal(b.actors.get_child_count(),0)
  b.spawner.set_multiplayer_authority(2)
  b.feed([spawn])
  assert.equal(b.actors.get_child_count(),0)
  b.spawner.set_multiplayer_authority(1)
  b.feed([spawn,spawn])
  assert.equal(b.actors.get_child_count(),1)
  assert.equal(b.events.length,1)
})
