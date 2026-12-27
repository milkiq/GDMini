import test from 'node:test'
import assert from 'node:assert/strict'
import {WebRTCPeerConnection,WebRTCMultiplayerPeer,SceneMultiplayer,dispose,utf8String} from '@gdmini/engine2d'
import {networkPort} from '../hosts/network.mjs'

function pair(){
  const sessions=[]
  class FakePeer {
    connectionState='new'
    iceGatheringState='new'
    signalingState='stable'
    channels=[]
    candidates=[]
    closed=0
    constructor(config){this.config=config;sessions.push(this)}
    createDataChannel(label,options){
      if(this.failOn===options.id)throw Error('channel refused')
      const channel={readyState:'connecting',label,ordered:true,id:null,...options,closed:0,
        close(){this.closed++;this.readyState='closed'},
        send(value){this.destination.onmessage?.({data:value})}}
      this.channels.push(channel)
      return channel
    }
    createOffer(){return Promise.resolve({type:'offer',sdp:'dummy'})}
    createAnswer(){return Promise.resolve({type:'answer',sdp:'reply'})}
    async setRemoteDescription(description){this.remoteDescription=description}
    async addIceCandidate(candidate){this.candidates.push(candidate)}
    close(){this.connectionState='closed';this.closed++}
  }
  const port=networkPort({RTCPeerConnection:FakePeer})
  function add(){
    const connection=new WebRTCPeerConnection(port)
    return [connection,sessions.at(-1)]
  }
  function link(a,b){
    a.connectionState=b.connectionState='connected'
    for(const ch of a.channels){
      const other=b.channels.find(dst=>dst.id===ch.id)
      assert.ok(other)
      ch.destination=other
      other.destination=ch
      ch.readyState=other.readyState='open'
    }
  }
  return {sessions,port,add,link}
}

test('unavailable RTC, configuration validation, invalid IDs and rollback of failed channel creation',()=>{
  const none=new WebRTCPeerConnection(networkPort({}))
  assert.equal(none.initialize(),2)
  assert.equal(none.create_offer(),2)
  assert.equal(none.create_data_channel('x'),null)
  const {add,port,sessions}=pair()
  const [pc,first]=add()
  assert.equal(pc.initialize(new Map([['iceServers',[new Map([['urls','file://invalid']])]]])),31)
  assert.equal(first.closed,1)
  assert.equal(pc.initialize(new Map([['iceServers',[]],['unsafe',pc]])),0)
  const session=sessions.at(-1)
  assert.deepEqual(session.config,{iceServers:[]})
  assert.equal(pc.create_data_channel('x',new Map([['negotiated',true]])),null)
  assert.equal(pc.create_data_channel('x',new Map([['maxPacketLifeTime',1],['maxRetransmits',0]])),null)
  assert.equal(pc.create_data_channel('x',new Map([['id',65535]])),null)
  assert.equal(pc.add_ice_candidate('a',-1,'c'),31)
  assert.equal(pc.set_remote_description('bad','sdp'),31)
  const multi=new WebRTCMultiplayerPeer()
  assert.equal(multi.add_peer(pc,1),3)
  assert.equal(multi.create_server([3]),31)
  assert.equal(multi.create_client(1),31)
  assert.equal(multi.create_mesh(0),31)
  assert.equal(multi.create_server([0,2]),0)
  assert.equal(multi.add_peer(pc,1),31)
  multi.refuse_new_connections=true
  assert.equal(multi.add_peer(pc,2),4)
  multi.refuse_new_connections=false
  session.failOn=3
  assert.equal(multi.add_peer(pc,2),1)
  assert.deepEqual(session.channels.map(c=>c.closed),[1,1])
  assert.equal(multi.has_peer(2),false)
  port.dispose()
  assert.equal(pc.get_connection_state(),5)
  assert.equal(session.closed,1)
})

test('WebRTC signals wait for poll, stale completions and disposed connections cannot call scripts',async()=>{
  const {add,port,sessions}=pair()
  const [pc,first]=add(),results=[]
  pc.session_description_created.connect((...args)=>results.push(args))
  pc.ice_candidate_created.connect((...args)=>results.push(args))
  const stale=first.onicecandidate
  assert.equal(pc.create_offer(),0)
  assert.equal(pc.create_offer(),1)
  assert.equal(pc.create_data_channel('late'),null)
  assert.equal(pc.initialize(),0)
  stale({candidate:{candidate:'stale'}})
  const second=sessions.at(-1)
  second.onicecandidate({candidate:{sdpMid:'data',sdpMLineIndex:1,candidate:'local'}})
  assert.equal(pc.add_ice_candidate('data',1,'remote'),0)
  assert.deepEqual(second.candidates,[])
  assert.equal(pc.set_remote_description('offer','test'),0)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(results,[])
  assert.deepEqual(second.candidates,[{sdpMid:'data',sdpMLineIndex:1,candidate:'remote'}])
  pc.poll()
  assert.deepEqual(results,[['data',1,'local'],['answer','reply']])
  assert.equal(pc.initialize(),0)
  const last=sessions.at(-1)
  last.createOffer=()=>Promise.reject(Error('bad offer'))
  pc.create_offer()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(pc.get_connection_state(),4)
  pc[dispose]()
  port.dispose()
  assert.equal(last.closed,1)
  assert.equal(results.length,2)
})

test('channel packet type, queue limit, partial connection and forced disposal',()=>{
  const {add,port,link}=pair(),[l,ls]=add(),[r,rs]=add()
  const options=new Map([['negotiated',true],['id',9]])
  const a=l.create_data_channel('plain',options),b=r.create_data_channel('plain',options)
  assert.equal(a.put_packet([0]),3)
  a.get_packet()
  assert.equal(a.get_packet_error(),3)
  assert.equal(a.get_max_retransmits(),65535)
  link(ls,rs)
  a.write_mode=0
  assert.equal(a.put_packet([65,66]),0)
  assert.equal(utf8String(b.get_packet()),'AB')
  assert.equal(b.was_string_packet(),true)
  a.write_mode=1
  assert.equal(a.put_packet(Array(65531).fill(1)),0)
  assert.equal(b.get_available_packet_count(),0)
  assert.equal(a.put_packet([255,1]),0)
  assert.deepEqual(b.get_packet(),[255,1])
  assert.equal(b.was_string_packet(),false)
  a.put_packet([3])
  port.dispose()
  assert.equal(b.get_available_packet_count(),0)
  assert.equal(b.get_ready_state(),3)
  assert.equal(l.get_connection_state(),5)
  assert.equal(r.get_connection_state(),5)
  assert.equal(ls.channels[0].closed,1)
  assert.equal(rs.channels[0].closed,1)
})

test('mesh packets rotate across peers, including a channel read through get_peer',()=>{
  const {add,link,port}=pair(),local=new WebRTCMultiplayerPeer()
  assert.equal(local.create_mesh(9),0)
  const remotes=[2,3].map(id=>{
    const remote=new WebRTCMultiplayerPeer(),[l,ls]=add(),[r,rs]=add()
    assert.equal(remote.create_mesh(id),0)
    assert.equal(local.add_peer(l,id),0)
    assert.equal(remote.add_peer(r,9),0)
    link(ls,rs)
    remote.poll()
    return remote
  })
  local.poll()
  assert.equal(local.is_server_relay_supported(),false)
  for(const remote of remotes){
    remote.put_packet([remote.get_unique_id()])
    remote.transfer_mode=1
    remote.put_packet([remote.get_unique_id()+10])
  }
  local.poll()
  assert.equal(local.get_packet_peer(),2)
  assert.deepEqual(local.get_packet(),[2])
  assert.equal(local.get_packet_peer(),3)
  assert.deepEqual(local.get_peer(3).get('channels')[0].get_packet(),[3])
  local.poll()
  assert.equal(local.get_available_packet_count(),2)
  assert.equal(local.get_packet_peer(),2)
  assert.equal(local.get_packet_mode(),1)
  assert.deepEqual(local.get_packet(),[12])
  assert.equal(local.get_packet_peer(),3)
  assert.deepEqual(local.get_packet(),[13])
  assert.equal(local.get_available_packet_count(),0)
  port.dispose()
})

test('server relays only admitted raw packets, hands out membership and honors negative targets',()=>{
  const {add,link,port}=pair()
  const hub=new WebRTCMultiplayerPeer(),server=new SceneMultiplayer()
  assert.equal(hub.create_server(),0)
  server.root_path='/root'
  server.multiplayer_peer=hub
  const packets=[]
  server.peer_packet.connect((id,data)=>packets.push([1,id,data]))
  function join(id){
    const peer=new WebRTCMultiplayerPeer(),api=new SceneMultiplayer()
    peer.create_client(id)
    api.root_path='/root'
    api.multiplayer_peer=peer
    const [remote,rs]=add(),[client,cs]=add()
    assert.equal(hub.add_peer(remote,id),0)
    assert.equal(peer.add_peer(client,1),0)
    api.peer_packet.connect((from,data)=>packets.push([id,from,data]))
    link(rs,cs)
    return api
  }
  const a=join(7),b=join(9)
  const run=()=>{server.poll();a.poll();b.poll()}
  run()
  assert.deepEqual(server.get_peers(),[7,9])
  assert.deepEqual(a.get_peers(),[1,9])
  assert.deepEqual(b.get_peers(),[1,7])
  assert.equal(a.send_bytes([10],0),0)
  assert.equal(a.send_bytes([11],-1),0)
  assert.equal(a.send_bytes([12],-9),0)
  assert.equal(b.send_bytes([13],7),0)
  assert.equal(b.multiplayer_peer.put_packet([7,3,7,0,0,0,0,123]),0)
  run()
  assert.deepEqual(packets,[[1,7,[10]],[1,7,[12]],[7,9,[13]],[9,7,[10]],[9,7,[11]]])
  hub.disconnect_peer(9)
  run()
  assert.deepEqual(a.get_peers(),[1])
  assert.deepEqual(server.get_peers(),[7])
  port.dispose()
})
