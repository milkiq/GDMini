import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {networkPort} from '../hosts/network.mjs'

// The SDK shape is simulated. Its underlying connection is a real WebSocket
// to a stock Godot server, just like the browser port used alongside it.
const sdk={connectSocket({url,protocols}){
  assert.match(url,/^ws:\/\/127\.0\.0\.1:\d+\//)
  const socket=new WebSocket(url,protocols)
  socket.binaryType='arraybuffer'
  return {
    onOpen(f){socket.onopen=()=>f({protocol:socket.protocol})},
    onMessage(f){socket.onmessage=f},
    onClose(f){socket.onclose=f},
    onError(f){socket.onerror=f},
    offOpen(){socket.onopen=null},
    offMessage(){socket.onmessage=null},
    offClose(){socket.onclose=null},
    offError(){socket.onerror=null},
    close({code,reason}){socket.close(code,reason)},
    send({data}){socket.send(data)}
  }
}}

async function create(dir,spatial,mini=false){
  const module=await import(pathToFileURL(resolve(dir,'payload/game.mjs')))
  const host={network:networkPort(mini?sdk:undefined)}
  const game=spatial?module.createGame(host).startGame():module.createGame(undefined,undefined,host)
  const n=spatial?game.tree.current_scene:module.entryNode(game.tree.root)
  return {n,step(){if(spatial)game.step(1/60);else game.frame(1/60)},dispose(){host.network.dispose()}}
}

async function until(label,clients,condition,raw=false){
  const start=Date.now()
  for(;;){
    for(const client of clients){
      if(raw)client.n.poll_raw()
      client.step()
    }
    if(condition())return
    if(Date.now()-start>8000){
      const state=clients.map(({n})=>[n.status(),n.events,n.packets,n.auth_result])
      assert.fail(label+' '+JSON.stringify(state))
    }
    await delay(5)
  }
}

const [expectedPath,two,three,rawPort,roomPort,authPort]=process.argv.slice(2)
if(expectedPath==='--offline'){
  const client=await create(two,three==='webgl3d')
  try{assert.equal(client.n.current(),1)}finally{client.dispose()}
  console.log('PASS',three,'implicit multiplayer getter')
}else{
  const expected=JSON.parse(readFileSync(expectedPath,'utf8'))
  const clients=[]
  const url=port=>'ws://127.0.0.1:'+port+'/room'
  try{
    for(const [dir,spatial] of [[two,false],[three,true]]){
      const raw=await create(dir,spatial,spatial)
      clients.push(raw)
      const n=raw.n
      assert.deepEqual([n.defaults(),n.subtree()],expected)
      assert.equal(n.open_client(url(rawPort),false,false),0)
      assert.equal(n.status()[0],1)
      await until('waiting for ID',[raw],()=>n.status()[0]===2,true)
      assert.ok(n.status()[1]>1)
      assert.deepEqual(n.events,[['connected',1,2]])
      assert.deepEqual(n.start_raw(),['gdmini-v1',url(rawPort),1,0,0,0])
      await until('raw and Variant replies',[raw],()=>n.packets.length===2,true)
      assert.deepEqual(n.packets,[[1,2,0,'2aff007f',0,29],['来自 Godot',1235,3]])
      n.stop_client(false)
      await until('graceful close',[raw],()=>n.status()[0]===0,true)
      assert.deepEqual(n.events.at(-1),['disconnected',1])
      assert.equal(n.status()[1],0)
      console.log('PASS',spatial?'webgl3d SocketTask':'webgl2 WebSocket','stock defaults, raw packets, typed Variant, disconnect')
    }
    const a=await create(two,false,true),b=await create(three,true)
    clients.push(a,b)
    const both=[a,b]
    assert.equal(a.n.set_auto(false),false)
    assert.equal(a.n.open_client(url(roomPort),true,false),0)
    await until('manual poll',both,()=>{
      assert.equal(a.n.manual_poll(),0)
      return a.n.status()[0]===2
    })
    assert.equal(a.n.set_auto(true),true)
    assert.deepEqual(a.n.events,[['connected',1,2],['joined'],['added',1]])
    assert.equal(b.n.open_client(url(roomPort),true,false),0)
    await until('relay membership',both,()=>both.every(c=>c.n.status()[5].length===2))
    const idA=a.n.status()[1],idB=b.n.status()[1]
    assert.deepEqual(a.n.status(),[2,idA,idA,false,0,[1,idB]])
    assert.deepEqual(b.n.status(),[2,idB,idB,false,0,[1,idA]])
    assert.equal(a.n.send_to(1,'服务端'),0)
    assert.equal(a.n.send_to(0,'广播'),0)
    assert.equal(a.n.send_to(idB,'直发'),0)
    assert.equal(b.n.send_to(-1,'排除服务器'),0)
    await until('server echo and relay',both,()=>a.n.packets.length>=3&&b.n.packets.length>=2)
    assert.deepEqual(a.n.packets.filter(row=>row[0]===1),[[1,1,'echo/服务端',29],[1,1,'echo/广播',29]])
    assert.deepEqual(a.n.packets.filter(row=>row[0]!==1),[[idB,idB,'排除服务器',29]])
    assert.deepEqual(b.n.packets,[[idA,idA,'广播',29],[idA,idA,'直发',29]])
    assert.equal(a.n.status()[4],0)
    b.n.stop_client(false)
    await until('relay departure',both,()=>a.n.status()[5].length===1&&b.n.status()[0]===0)
    assert.deepEqual(a.n.events.at(-1),['removed',idB])
    assert.deepEqual(b.n.events.slice(-3),[['disconnected',1],['removed',1],['left']])
    a.n.stop_client(true)
    a.step()
    assert.deepEqual(a.n.events.at(-1),['left'])
    assert.ok(!a.n.events.some(e=>e[0]==='disconnected'))
    console.log('PASS cross-profile stock SceneMultiplayer address, broadcast, exclusion, relay and sender identity')
    for(const [dir,spatial] of [[two,false],[three,true]]){
      const client=await create(dir,spatial,spatial)
      clients.push(client)
      const {n}=client
      assert.equal(n.open_client(url(authPort),true,true),0)
      await until('challenge/response',[client],()=>n.status()[5].length===1)
      assert.deepEqual(n.auth_result,[['authenticating',1,[1]],['challenge',0,0]])
      assert.equal(n.send_to(1,'已认证'),0)
      await until('authenticated echo',[client],()=>n.packets.length===1)
      assert.deepEqual(n.packets,[[1,1,'echo/已认证',29]])
      n.stop_client(false)
      await until('authenticated close',[client],()=>n.status()[0]===0)
    }
    console.log('PASS both exports authenticate against stock SceneMultiplayer and exchange raw bytes')
  }finally{
    for(const client of clients)client.dispose()
  }
}
