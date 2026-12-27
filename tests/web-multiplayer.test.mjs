import test from 'node:test'
import assert from 'node:assert/strict'
import {WebSocketMultiplayerPeer,WebSocketPeer,MultiplayerPeer,PacketPeer,
  OfflineMultiplayerPeer,SceneMultiplayer,MultiplayerAPI,SceneTree,Node,dispose,
  var_to_bytes,packedType} from '@gdmini/engine2d'
import {networkPort} from '../hosts/network.mjs'

const endpoint='ws://127.0.0.1:34567/test'
function fixture(){
  const jobs=[]
  const port=networkPort({connectSocket(options){
    const job={options,sent:[],closes:[],detached:[]}
    jobs.push(job)
    return {
      onOpen:f=>job.open=f,onClose:f=>job.close=f,onMessage:f=>job.message=f,onError:f=>job.error=f,
      offOpen:f=>job.detached.push(f),offClose:f=>job.detached.push(f),
      offMessage:f=>job.detached.push(f),offError:f=>job.detached.push(f),
      close:info=>job.closes.push(info.code),
      send:({data,fail})=>{job.sent.push([...new Uint8Array(data)]);if(job.fail)fail()}
    }
  }})
  const peer=new WebSocketMultiplayerPeer(port)
  function connect(){
    assert.equal(peer.create_client(endpoint),0)
    const job=jobs.at(-1)
    job.open({protocol:'room'})
    job.packet=(...bytes)=>job.message({data:Uint8Array.from(bytes).buffer})
    return job
  }
  return {peer,port,jobs,connect}
}

test('offline defaults, class lineage, Web failures and empty packet semantics',()=>{
  const api=MultiplayerAPI.create_default_interface()
  assert.ok(api instanceof SceneMultiplayer)
  assert.ok(api.multiplayer_peer instanceof OfflineMultiplayerPeer)
  assert.ok(api.multiplayer_peer instanceof MultiplayerPeer)
  assert.ok(api.multiplayer_peer instanceof PacketPeer)
  assert.equal(api.poll(),0)
  assert.equal(api.get_unique_id(),1)
  assert.equal(api.is_server(),true)
  assert.equal(api.multiplayer_peer.get_connection_status(),2)
  assert.deepEqual(api.multiplayer_peer.get_packet(),[])
  assert.equal(api.multiplayer_peer.get_packet_error(),0)
  const peer=new WebSocketMultiplayerPeer()
  assert.equal(peer.create_server(30000),2)
  assert.equal(peer.create_client(endpoint),2)
  assert.equal(peer.create_client('file:///no'),31)
  assert.equal(peer.get_connection_status(),0)
  assert.equal(peer.put_packet([1]),3)
  assert.equal(peer.put_packet([]),0)
  assert.deepEqual(peer.get_packet(),[])
  assert.equal(peer.get_packet_error(),3)
  assert.equal(peer.get_peer(1),null)
  api.multiplayer_peer=peer
  assert.ok(api.multiplayer_peer instanceof OfflineMultiplayerPeer)
  api.multiplayer_peer=null
  assert.equal(api.has_multiplayer_peer(),false)
  assert.equal(api.send_bytes([]),30)
  assert.equal(api.send_bytes([1]),3)
  for(let i=0;i<100;i++){
    const id=peer.generate_unique_id()
    assert.ok(Number.isInteger(id)&&id>1&&id<=0x7fffffff)
  }
})

test('signed little-endian ID, packet ownership, reliable channel and graceful disconnect',()=>{
  const {peer,port,connect}=fixture(),events=[]
  peer.supported_protocols=[' room ']
  peer.handshake_headers=['X-Not-Sent: 1']
  peer.get_supported_protocols()[0]='changed'
  peer.transfer_mode=0
  peer.transfer_channel=4
  peer.peer_connected.connect(id=>events.push([id,peer.get_unique_id(),peer.get_available_packet_count()]))
  peer.peer_disconnected.connect(id=>events.push([id,peer.get_connection_status()]))
  const job=connect()
  assert.deepEqual(job.options.protocols,['room'])
  assert.equal(job.options.header,undefined)
  assert.equal(peer.create_client(endpoint),22)
  assert.equal(peer.create_server(5000),22)
  peer.poll()
  assert.equal(peer.get_connection_status(),1)
  assert.equal(peer.put_packet([0]),3)
  const socket=peer.get_peer(1)
  assert.ok(socket instanceof WebSocketPeer)
  assert.equal(socket.get_selected_protocol(),'room')
  job.packet(1,2,3,4)
  const bytes=Buffer.of(255,128,0)
  job.message({data:bytes})
  bytes.fill(0)
  job.packet(99)
  assert.equal(events.length,0)
  peer.poll()
  assert.deepEqual(events,[[1,0x04030201,0]])
  assert.equal(peer.get_available_packet_count(),2)
  assert.equal(peer.get_packet_peer(),1)
  assert.equal(peer.get_packet_mode(),2)
  assert.equal(peer.get_packet_channel(),0)
  assert.deepEqual(peer.get_packet(),[255,128,0])
  assert.deepEqual(peer.get_packet(),[99])
  assert.equal(socket.get_packet_error(),0)
  peer.get_packet()
  assert.equal(peer.get_packet_error(),2)
  peer.set_target_peer(-1)
  assert.equal(peer.put_packet([4,5,6]),0)
  assert.deepEqual(job.sent,[[4,5,6]])
  peer.disconnect_peer(77)
  assert.deepEqual(job.closes,[])
  peer.disconnect_peer(1)
  assert.deepEqual(job.closes,[1000])
  assert.equal(socket.get_ready_state(),2)
  job.close({code:1000,reason:'bye'})
  peer.poll()
  peer.poll()
  assert.deepEqual(events,[[1,0x04030201,0],[1,2]])
  assert.equal(peer.get_unique_id(),0)
  assert.equal(peer.get_peer(1),null)
  assert.equal(socket.get_close_reason(),'bye')
  port.dispose()
})

test('bad handshake, timeouts, stale transport callbacks and close during a signal',t=>{
  let time=200
  t.mock.method(Date,'now',()=>time)
  const {peer,port,connect,jobs}=fixture()
  let connected=0,disconnected=0
  peer.peer_connected.connect(()=>connected++)
  peer.peer_disconnected.connect(()=>disconnected++)
  for(const bytes of [[],[34],[1,0,0,0],[0,0,0,0],[4,0,0,128],[2,0,0,0,0]]){
    const job=connect()
    job.packet(...bytes)
    job.packet(42,0,0,0)
    peer.poll()
    assert.deepEqual(job.closes,[1000])
    assert.equal(peer.get_connection_status(),0)
    assert.equal(peer.get_available_packet_count(),0)
    assert.equal(job.detached.length,4)
  }
  assert.equal(connected,0)
  peer.handshake_timeout=.01
  peer.handshake_timeout=0
  assert.equal(peer.get_handshake_timeout(),.01)
  assert.equal(peer.create_client(endpoint),0)
  time+=11
  peer.poll()
  assert.equal(peer.get_connection_status(),0)
  assert.equal(jobs.at(-1).detached.length,4)
  const stale=connect()
  time+=11
  peer.poll()
  assert.equal(peer.get_connection_status(),0)
  const fresh=connect()
  stale.open({});stale.packet(2,0,0,0);stale.error();stale.close({})
  peer.poll()
  assert.equal(peer.get_connection_status(),1)
  peer.peer_connected.connect(()=>{peer.close();connect()},4)
  fresh.packet(32,0,0,0)
  fresh.packet(1,2,3)
  peer.poll()
  assert.equal(peer.get_connection_status(),1)
  assert.equal(peer.get_available_packet_count(),0)
  const last=jobs.at(-1)
  last.packet(3,0,0,0)
  peer.poll()
  peer.disconnect_peer(1,true)
  assert.equal(connected,2)
  assert.equal(disconnected,0)
  assert.equal(last.detached.length,4)
  port.dispose()
  assert.ok(jobs.every(job=>job.closes.length===1))
})

test('bounded data-only serialization, queue backpressure and errors stay local to their packet API',()=>{
  const {peer,connect}=fixture()
  peer.encode_buffer_max_size=1025
  peer.set_encode_buffer_max_size(512)
  peer.set_encode_buffer_max_size(268435457)
  assert.equal(peer.get_encode_buffer_max_size(),2048)
  peer.max_queued_packets=2
  peer.outbound_buffer_size=0
  const job=connect()
  job.packet(255,255,255,127)
  peer.poll()
  assert.equal(peer.get_unique_id(),0x7fffffff)
  peer.get_packet()
  assert.equal(peer.get_packet_error(),2)
  job.packet(...var_to_bytes(new Map([['key','🌏']])))
  job.packet(24,0,0,0,1,0,0,0)
  job.packet(35)
  peer.poll()
  assert.equal(peer.get_available_packet_count(),2)
  assert.equal(peer.get_var(true),null)
  assert.deepEqual(peer.get_var(),new Map([['key','🌏']]))
  assert.equal(peer.get_var(),null)
  assert.equal(peer.get_packet_error(),2)
  assert.equal(peer.put_var('x'.repeat(2048)),6)
  assert.equal(peer.put_var(peer),30)
  assert.equal(peer.put_var('x',true),31)
  assert.equal(peer.put_var(2,false,'float'),0)
  assert.deepEqual(job.sent,[[3,0,0,0,0,0,0,64]])
  for(let i=0;i<5;i++){job.packet(1);job.packet(2);peer.poll()}
  assert.equal(peer.get_available_packet_count(),2)
  assert.ok(peer.get_peer(1).get_available_packet_count()<=2)
  job.fail=true
  assert.equal(peer.put_packet([1]),1)
  peer.poll()
  assert.equal(peer.get_connection_status(),0)
  assert.equal(peer.get_available_packet_count(),0)
  assert.equal(job.detached.length,4)
})

test('slow readers preserve FIFO order and a missing close acknowledgement has a deadline',t=>{
  let now=500
  t.mock.method(Date,'now',()=>now)
  const {peer,port,connect}=fixture(),events=[]
  peer.handshake_timeout=.05
  peer.inbound_buffer_size=4
  peer.peer_disconnected.connect(id=>events.push(id))
  const job=connect()
  job.packet(12,0,0,0);peer.poll()
  job.packet(10,11,12);peer.poll()
  job.packet(20,21,22);job.packet(23);peer.poll()
  assert.equal(peer.get_available_packet_count(),1)
  assert.equal(peer.get_peer(1).get_available_packet_count(),2)
  assert.deepEqual(peer.get_packet(),[10,11,12])
  peer.poll()
  assert.deepEqual(peer.get_packet(),[20,21,22])
  assert.deepEqual(peer.get_packet(),[23])
  peer.disconnect_peer(1)
  now+=25
  peer.disconnect_peer(1)
  peer.poll()
  assert.equal(peer.get_connection_status(),2)
  now+=26
  peer.poll()
  assert.equal(peer.get_connection_status(),0)
  assert.equal(job.detached.length,4)
  job.close({code:1000})
  peer.poll()
  assert.deepEqual(events,[1])
  assert.deepEqual(job.closes,[1000])
  port.dispose()
})

test('closing the transport in an earlier signal handler prevents scene admission',()=>{
  const {peer,connect,port}=fixture(),api=new SceneMultiplayer(),events=[]
  peer.peer_connected.connect(()=>peer.close())
  const job=connect()
  api.multiplayer_peer=peer
  api.connection_failed.connect(()=>events.push('failed'))
  api.connected_to_server.connect(()=>events.push('connected'))
  job.packet(10,0,0,0)
  api.poll()
  assert.deepEqual(events,['failed'])
  assert.deepEqual(api.get_peers(),[])
  port.dispose()
})

test('automatic polling precedes process_frame, honors subtree boundaries and rejects unsolicited commands',()=>{
  const {peer,port,connect}=fixture()
  const root=new Node(),room=new Node(),other=new Node(),player=new Node(),tree=new SceneTree()
  root.name='root';room.name='Room';other.name='Room2';player.name='Player'
  root.add_child(room);root.add_child(other);room.add_child(player)
  tree.mount(root)
  const api=new SceneMultiplayer(),events=[]
  tree.set_multiplayer(api,'/root/Room')
  assert.equal(other.multiplayer,root.multiplayer)
  assert.equal(player.multiplayer,api)
  room.set_multiplayer_authority(42)
  const job=connect()
  api.multiplayer_peer=peer
  api.connected_to_server.connect(()=>events.push('joined'))
  api.peer_connected.connect(id=>events.push(['add',id]))
  api.peer_disconnected.connect(id=>events.push(['del',id]))
  api.peer_packet.connect((id,data)=>events.push([id,api.get_remote_sender_id(),packedType(data),data]))
  api.server_disconnected.connect(()=>events.push('left'))
  tree.process_frame.connect(()=>events.push('frame'))
  job.packet(42,0,0,0)
  job.packet(7,1,43,0,0,0)
  job.packet(7,1,43,0,0,0)
  job.packet(7,1,1,0,0,0)
  job.packet(7,3,55,0,0,0,3,9)
  job.packet(7,3,43,0,0,0,3,1,2)
  job.packet(0,0,0,0,0,0,0)
  job.packet(7,3)
  job.packet(3)
  job.packet(4,123)
  job.packet(3,147)
  tree.physicsStep()
  assert.deepEqual(events,[])
  tree.process(1/60)
  assert.deepEqual(events,['joined',['add',1],['add',43],[43,43,29,[1,2]],[1,1,29,[147]],'frame'])
  assert.equal(api.get_remote_sender_id(),0)
  assert.equal(player.is_multiplayer_authority(),true)
  assert.equal(api.send_bytes([255],-1),0)
  assert.deepEqual(job.sent.at(-1),[7,3,255,255,255,255,3,255])
  tree.multiplayer_poll=false
  job.packet(7,2,43,0,0,0)
  tree.process(1/60)
  assert.deepEqual(api.get_peers(),[1,43])
  api.poll()
  assert.deepEqual(api.get_peers(),[1])
  port.dispose();api.poll()
  assert.deepEqual(events.slice(-3),[['del',43],['del',1],'left'])
  tree.set_multiplayer(null,'/root/Room')
  assert.equal(api.root_path,'')
  assert.equal(room.multiplayer,root.multiplayer)
})

test('authentication isolates pending packets, expires and detaches callbacks when a peer is replaced',t=>{
  let now=1000
  t.mock.method(Date,'now',()=>now)
  const {peer,connect}=fixture(),api=new SceneMultiplayer(),events=[]
  api.root_path='/root'
  api.auth_callback=(id,data)=>events.push([id,data])
  api.peer_authenticating.connect(id=>events.push(['pending',id]))
  api.peer_authentication_failed.connect(id=>events.push(['failed',id]))
  api.peer_packet.connect(()=>events.push('raw'))
  api.connected_to_server.connect(()=>events.push('joined'))
  api.connection_failed.connect(()=>events.push('connection_failed'))
  const bad=connect()
  api.multiplayer_peer=peer
  bad.error()
  api.poll()
  assert.deepEqual(events,['connection_failed'])
  const job=connect()
  job.packet(2,0,0,0);job.packet(3,123);job.packet(7,0,41)
  api.poll()
  assert.deepEqual(events.slice(1),[['pending',1],[1,[41]]])
  assert.deepEqual(api.get_peers(),[])
  assert.equal(api.send_auth(1,[12]),0)
  assert.equal(api.complete_auth(1),0)
  assert.equal(api.complete_auth(1),13)
  assert.equal(api.send_auth(1,[12]),13)
  assert.deepEqual(job.sent,[[7,0,12],[7,0]])
  job.packet(7,0);job.packet(3,0)
  api.poll()
  assert.deepEqual(events.slice(-2),['joined','raw'])
  assert.deepEqual(api.get_peers(),[1])
  job.close({code:1000});api.poll()
  const again=connect()
  again.packet(9,0,0,0);api.poll()
  now+=3000
  api.poll()
  assert.deepEqual(events.at(-1),['failed',1])
  assert.deepEqual(api.get_authenticating_peers(),[])
  assert.deepEqual(again.closes,[1000])
  api[dispose]()
  peer[dispose]()
  assert.equal(again.detached.length,4)
  assert.deepEqual(again.closes,[1000])
})
