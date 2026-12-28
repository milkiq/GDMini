import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {networkPort} from '../hosts/network.mjs'

const [expected,web,mini,port]=process.argv.slice(2)
const defaults=JSON.parse(readFileSync(expected,'utf8')),url='ws://127.0.0.1:'+port+'/rpc'
const sdk={connectSocket(options){
  assert.equal(options.url,url)
  const socket=new WebSocket(url)
  socket.binaryType='arraybuffer'
  return {onOpen(fn){socket.onopen=()=>fn({})},onMessage(fn){socket.onmessage=fn},
    onError(fn){socket.onerror=fn},onClose(fn){socket.onclose=fn},
    send({data}){socket.send(data)},close({code,reason}){socket.close(code,reason)}}
}}
const clients=[]
async function open(path,spatial){
  const mod=await import(pathToFileURL(path+'/payload/game.mjs'))
  const host={network:networkPort(spatial?sdk:undefined)}
  const game=spatial?mod.createGame(host).startGame():mod.createGame(undefined,undefined,host)
  const n=spatial?game.tree.current_scene:mod.entryNode(game.tree.root)
  clients.push({n,step:()=>spatial?game.step(1/60):game.frame(1/60),dispose:()=>host.network.dispose()})
  assert.deepEqual(n.defaults(),defaults)
  assert.equal(n.connect_room(url),0)
  return n
}
async function until(label,condition){
  const start=Date.now()
  while(Date.now()-start<5500){
    for(const client of clients)client.step()
    if(condition())return
    await delay(6)
  }
  assert.fail(label+' '+JSON.stringify(clients.map(({n})=>[n.multiplayer.get_peers(),n.events,
    n.title,n.score,n.full_count,n.delta_count,n.points,n.note])))
}
try{
  const a=await open(web,false)
  await until('stock synchronization',()=>a.title==='server'&&a.score===812)
  const b=await open(mini,true)
  await until('second replica and relay',()=>b.title==='server'&&b.score===812&&
    b.get_node('Drone').position.z===48&&[a,b].every(n=>n.multiplayer.get_peers().length===2))
  assert.equal(a.get_node_or_null('Drone'),null)
  assert.equal(b.get_node('Drone').position.x,5.25)
  const writer=a.multiplayer.get_unique_id(),reader=b.multiplayer.get_unique_id()
  for(const n of [a,b]){
    assert.equal(n.position_x(),7.25)
    assert.ok(n.full_count>=1)
    assert.equal(n.delta_count,1)
    n.set_writer(writer)
    assert.deepEqual(n.request(),[0,0,0])
    await until('RPC replies',()=>n.events.length>=4)
    assert.deepEqual(n.events,[['reply',1,'消息',-4294967301,true,27,4.5,-6],
      ['binary',1,'00ff80'],['pong',1],['config',1,'reply']])
    assert.equal(n.multiplayer.get_remote_sender_id(),0)
    n.events.length=0
  }
  assert.deepEqual(a.route(reader),[0,0])
  await until('relayed RPCs',()=>b.events.length>=3)
  assert.deepEqual(a.events,[['salute',writer,'all',8],['salute',writer,'except',42]])
  assert.deepEqual(b.events,[['salute',writer,'direct',12],...a.events])
  // After the cache handshake, a compact method ID cannot bypass authority.
  assert.equal(a.rpc_id(reader,'pong'),0)
  assert.equal(a.rpc_id(reader,'_ready'),31)
  assert.equal(a.rpc_id(reader,'binary',a),30)
  a.points=47
  a.note='client'
  await until('client to stock and other profile',()=>[a,b].every(n=>n.title==='accepted')&&
    b.points===47&&b.note==='client')
  assert.equal(b.events.length,3)
  assert.equal(b.delta_count,2)
  writeFileSync(join(dirname(expected),'stop'),'')
  await until('stock shutdown',()=>[a,b].every(n=>n.peer.get_connection_status()===0))
  console.log('PASS stock Godot 4.8 RPC, authority, targets, path caches and bidirectional synchronization on WebSocket and SocketTask')
}finally{for(const client of clients)client.dispose()}
