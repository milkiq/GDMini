import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {networkPort} from '../hosts/network.mjs'

const [path,renderer,port]=process.argv.slice(2)
const spatial=renderer==='webgl3d',url='ws://127.0.0.1:'+port+'/spawn'
const sdk={connectSocket(options){
  assert.equal(options.url,url)
  const socket=new WebSocket(url)
  socket.binaryType='arraybuffer'
  return {onOpen(fn){socket.onopen=()=>fn({})},onMessage(fn){socket.onmessage=fn},
    onError(fn){socket.onerror=fn},onClose(fn){socket.onclose=fn},
    send({data}){socket.send(data)},close({code,reason}){socket.close(code,reason)}}
}}
const mod=await import(pathToFileURL(path+'/payload/game.mjs'))
const host={network:networkPort(spatial?sdk:undefined)}
const game=spatial?mod.createGame(host).startGame():mod.createGame(undefined,undefined,host)
const room=spatial?game.tree.current_scene:mod.entryNode(game.tree.root)
const actors=room.get_node('Actors')
async function until(label,condition){
  const start=Date.now()
  while(Date.now()-start<5500){
    if(spatial)game.step(1/60)
    else game.frame(1/60)
    if(condition())return
    await delay(5)
  }
  assert.fail(label+' '+JSON.stringify([room.events,room.multiplayer.get_peers(),actors.get_children().map(n=>[n.name,n.position])]))
}
try{
  assert.deepEqual(room.defaults(),['../Actors',3,1,'res://actor.tscn',true,'res://extra.tscn',1,true,0])
  assert.equal(room.connect_room(url),0)
  await until('server scene and factory',()=>actors.get_child_count()===2&&actors.get_node('HostUnit').position.x===11)
  assert.equal(actors.get_node('SceneItem').position.x,5)
  assert.equal(room.send_unit(),true)
  await until('server saw first client update',()=>actors.get_node('HostUnit').position.x===55)
  room.move_unit()
  await until('server removed custom unit',()=>!actors.has_node('HostUnit'))
  room.remove_unit()
  await until('both clients removed all replicas',()=>!actors.get_child_count())
  assert.deepEqual(room.events,[['HostUnit','ready',0],['HostUnit','spawn',0],['SceneItem','spawn',5],
    ['ClientUnit','ready',0],['HostUnit','despawn',55],['SceneItem','despawn',5]])
  console.log('PASS '+renderer+' stock Godot scene and custom spawns, spawn snapshots, updates, limits and despawn')
}finally{
  room.multiplayer.multiplayer_peer=null
  room.peer.close()
  host.network.dispose()
}
