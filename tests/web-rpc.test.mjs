import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Node,SceneTree,SceneMultiplayer,MultiplayerPeer,SceneReplicationConfig,MultiplayerSynchronizer,
  registerSceneRPC,registerSyncFields,callableRPCId,methodCallable,gdBind,gdUnbind,
  trackCallable,nameCallable,packedBytes,utf8Bytes} from '@gdmini/engine2d'

class Wire extends MultiplayerPeer {
  sent=[]
  get_connection_status(){return 2}
  get_unique_id(){return this.self}
  get_packet_peer(){return this.from}
  is_server_relay_supported(){return this.relay}
  put_packet(data){this.sent.push([this.target,this.transfer_mode,this.transfer_channel,data.slice()]);return 0}
}
class Room extends Node {
  log=[]
  score=0
  note=0
  accept(value){this.log.push([this.multiplayer.get_remote_sender_id(),value])}
  authority(){this.accept('authority')}
  local(value=9){this.accept(value)}
  nested(){this.rpc_id(this.multiplayer.get_unique_id(),'local');this.accept('nested')}
  manual(){this.accept('manual')}
}
const digest=s=>createHash('md5').update(s).digest('hex')
const names='acceptauthoritylocalnested'
const any={rpc_mode:1},manual={...any,call_local:true}
registerSceneRPC(Room.prototype,{checksums:[digest(names),digest('manual'+names)],methods:[
  {name:'accept',types:['Variant'],minimum:1,config:any},
  {name:'authority',types:[],minimum:0,config:{rpc_mode:2}},
  {name:'local',types:['int'],minimum:0,config:{...manual,transfer_mode:1,channel:3}},
  {name:'nested',types:[],minimum:0,config:any},
  {name:'manual',types:[],minimum:0,choices:[manual]}
]},[Room.prototype.accept,Room.prototype.authority,Room.prototype.local,Room.prototype.nested,Room.prototype.manual])
registerSyncFields(Room.prototype,[['score','int',n=>n.score,(n,v)=>{n.score=v}],['note','int',n=>n.note,(n,v)=>{n.note=v}]])
const u32=n=>[n&255,n>>>8&255,n>>>16&255,n>>>24]
const simplify=(id,path='Room',methods=names)=>[1,...utf8Bytes(digest(methods)),0,...u32(id),...utf8Bytes(path),0]
function fixture(self=2,relay=false){
  const tree=new SceneTree(),root=new Node(),room=new Room(),wire=new Wire()
  root.name='root';room.name='Room';root.add_child(room);tree.mount(root)
  wire.self=self;wire.relay=relay
  const api=room.multiplayer
  api.multiplayer_peer=wire
  for(const id of [1,2,3])if(id!==self)wire.peer_connected.emit(id)
  wire.sent.length=0
  const feed=(from,...packets)=>{
    wire.from=from
    for(const data of packets)wire.pushPacket(Uint8Array.from(data))
    api.poll()
  }
  return {tree,root,room,wire,api,feed}
}

test('explicit endpoints, directed channels, compact IDs, bound methods and config copies',()=>{
  const {room,wire,api,feed}=fixture()
  assert.equal(new Room().rpc('local'),3)
  assert.equal(room.rpc_id(2,'authority'),31)
  assert.equal(room.rpc_id(1,'local',6),0)
  assert.deepEqual(wire.sent[0],[1,2,0,simplify(1)])
  assert.deepEqual(wire.sent[1],[1,1,3,[32,...u32(9|0x80000000),2,1,2,6,...utf8Bytes('Room'),0]])
  feed(1,[2,1,...u32(1)])
  assert.equal(room.rpc_id(-3,'local',7),0)
  assert.deepEqual(wire.sent.at(-1),[1,1,3,[0,1,2,1,2,7]])
  assert.deepEqual(room.log,[[2,7]])
  callableRPCId(gdBind(methodCallable(room,'accept'),5),1)
  assert.deepEqual(wire.sent.at(-1),[1,2,0,[0,1,0,1,2,5]])
  callableRPCId(gdUnbind(methodCallable(room,'authority'),1),1,77)
  assert.deepEqual(wire.sent.at(-1),[1,2,0,[128,1,1]])
  wire.sent.length=0
  callableRPCId(nameCallable(trackCallable(()=>{},room),'authority'),1)
  assert.equal(room.rpc_id(27,'authority'),0)
  assert.equal(room.rpc_id(2,'manual'),31)
  room.rpc_config('manual',new Map([['rpc_mode',1]]))
  assert.equal(room.get_node_rpc_config(),null)
  room.rpc_config('manual',new Map(Object.entries(manual)))
  room.get_node_rpc_config().get('manual').set('rpc_mode',0)
  assert.equal(api.rpc(2,room,'manual'),0)
  assert.deepEqual(room.log.at(-1),[2,'manual'])
  room.rpc_config('manual',null)
  assert.equal(room.rpc_id(2,'manual'),31)
  assert.deepEqual(wire.sent,[])
})

test('incoming calls require matching declarations, paths, peer authority and complete data',()=>{
  const {room,api,tree,feed,wire}=fixture()
  const call=[128,7,1],full=[160,...u32(0x80000006),1,...utf8Bytes('Room'),0]
  feed(99,simplify(7),call)
  feed(1,simplify(7,'../Room'),simplify(7,'/root/Room'),full,simplify(7,'Room','different'),call)
  assert.deepEqual(wire.sent,[[1,2,0,[2,0,...u32(7)]]])
  feed(3,simplify(7),call,full)
  feed(1,simplify(7),[128,7,77],[128,7,0],[0,7,0,1,24,0,0,0],[0,7,0,1,2],[0,7,0,1,2,5,0],
    [0,7,0,1,194,0,0,0,0,0,0,32,0],[0,7,2,1,129],[0,7,0,1,3,0,0,0,0,0,128,127])
  assert.deepEqual(room.log,[])
  feed(1,full,[128,7,3],[128,7,0,1,2,255])
  assert.deepEqual(room.log,[[1,'authority'],[2,9],[1,'nested'],[1,packedBytes([1,2,255])]])
  assert.equal(api.get_remote_sender_id(),0)
  const cycle=[]
  cycle.push(cycle)
  for(const bad of [cycle,room,()=>{},[new Map([['key',room]])],NaN,Infinity,2**53])
    assert.equal(room.rpc_id(1,'accept',bad),30)
  wire.peer_disconnected.emit(1);wire.peer_connected.emit(1)
  feed(1,call)
  tree.set_multiplayer(new SceneMultiplayer(),'/root/Room')
  feed(1,simplify(7),call)
  assert.equal(room.log.length,4)
})

test('server admits one relay hop and validates method authority without executing it',()=>{
  const {room,wire,feed}=fixture(1,true)
  const relay=(to,bytes)=>[7,3,...u32(to),...bytes],call=[0,4,0,1,2,8]
  feed(2,relay(3,call),relay(3,simplify(4)),relay(3,[128,4,1]),relay(3,relay(3,call)),relay(3,call))
  assert.deepEqual(wire.sent,[[3,2,0,relay(2,simplify(4))],[3,2,0,relay(2,call)]])
  assert.deepEqual(room.log,[])
})

test('pending authentication and replacement nodes cannot reuse a route',()=>{
  const {root,room,wire,api,feed}=fixture()
  const call=[128,5,1]
  wire.peer_disconnected.emit(1)
  api.auth_callback=()=>{}
  wire.peer_connected.emit(1)
  feed(1,simplify(5),call)
  assert.deepEqual(wire.sent,[])
  assert.equal(api.complete_auth(1),0)
  feed(1,[7,0],call)
  assert.deepEqual(room.log,[])
  feed(1,simplify(5),call)
  assert.deepEqual(room.log,[[1,'authority']])
  root.remove_child(room)
  const replacement=new Room()
  replacement.name='Room';root.add_child(replacement)
  feed(1,call)
  assert.deepEqual(replacement.log,[])
})

test('sync records use local slots only, detect stale sequences, truncate atomically and enforce visibility',()=>{
  const {room,wire,feed}=fixture()
  const sync=new MultiplayerSynchronizer(),cfg=new SceneReplicationConfig()
  cfg.add_property('.:score');cfg.add_property('.:note');cfg.property_set_watch('.:note',true)
  sync.name='Sync';sync.replication_config=cfg;room.add_child(sync)
  const id=u32(0x80000004),cache=simplify(4,'Room/Sync','')
  const full=(seq,n)=>[6,seq&255,seq>>>8,...id,...u32(2),2,n]
  const delta=(mask,n)=>[22,...id,...u32(mask),...u32(0),...u32(2),2,n]
  feed(3,cache,full(1,17),delta(1,23))
  feed(1,cache,full(65534,21),full(65533,20),delta(2,24),[...full(65535,22),1])
  assert.deepEqual([room.score,room.note],[21,0])
  feed(1,full(1,25),full(1,27),delta(1,33))
  assert.deepEqual([room.score,room.note],[25,33])
  sync.public_visibility=false
  sync.set_visibility_for(3,true)
  wire.sent.length=0
  room.rpc('authority')
  assert.deepEqual(wire.sent.map(x=>x[0]),[3,3])
  feed(3,[2,0,...u32(1)])
  room.rpc('authority')
  assert.equal(wire.sent.length,2)
})

test('full and delta replication wait for confirmation and respect intervals and MTU',t=>{
  let now=1000
  t.mock.method(Date,'now',()=>now)
  const {room,wire,api,feed}=fixture(1)
  const sync=new MultiplayerSynchronizer(),cfg=new SceneReplicationConfig()
  cfg.add_property('.:score');cfg.add_property('.:note');cfg.property_set_watch('.:note',true)
  sync.name='Sync';sync.replication_config=cfg;sync.public_visibility=false
  sync.set_visibility_for(2,true);sync.replication_interval=1;sync.delta_interval=0.5
  room.add_child(sync)
  api.max_sync_packet_size=127
  assert.equal(api.max_sync_packet_size,1350)
  api.max_sync_packet_size=128
  assert.equal(api.max_sync_packet_size,128)
  api.poll()
  assert.deepEqual(wire.sent,[[2,2,0,simplify(1,'Room/Sync','')]])
  wire.sent.length=0
  feed(2,[2,1,...u32(1)])
  const frames=()=>wire.sent.map(([to,mode,ch,b])=>[to,mode,ch,b[0],b.at(-1)])
  assert.deepEqual(frames(),[[2,0,0,6,0],[2,2,0,22,0]])
  wire.sent.length=0
  room.note=27;now+=499;api.poll()
  assert.deepEqual(frames(),[])
  now++;api.poll()
  assert.deepEqual(frames(),[[2,2,0,22,27]])
  now+=500;api.poll()
  assert.deepEqual(frames(),[[2,2,0,22,27],[2,0,0,6,0]])
})
