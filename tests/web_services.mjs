import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve,basename} from 'node:path'
import {pathToFileURL} from 'node:url'
import {networkPort} from '../hosts/network.mjs'

const dest=resolve(process.argv[2]),spatial=basename(dest)==='webgl3d'
const expected=JSON.parse(readFileSync(resolve(dest,'../expected.json'),'utf8'))
const api=await import(pathToFileURL(resolve(dest,'payload/game.mjs')))
let http,socket
const sent=[]
const sdk={
  request(config){http=config;return {abort(){http=null}}},
  connectSocket(info){
    assert.equal(info.url,'wss://test.invalid/ws')
    assert.deepEqual(info.protocols,['test-v1'])
    socket={}
    return {onOpen:fn=>socket.open=fn,onClose:fn=>socket.close=fn,
      onMessage:fn=>socket.receive=fn,onError:fn=>socket.error=fn,
      send:({data})=>sent.push(typeof data==='string'?data:[...new Uint8Array(data)]),
      close:({code,reason})=>{socket.close({code,reason})}}
  }
}
const host={network:networkPort(sdk)}
const game=spatial?api.createGame(host).startGame():api.createGame(undefined,undefined,host)
const n=spatial?game.tree.current_scene:api.entryNode(game.tree.root)
assert.deepEqual([n.byte_case(),n.make_client()],expected)
assert.equal(n.start('https://test.invalid/events'),0)
assert.equal(http.url,'https://test.invalid/events')
assert.equal(http.method,'POST')
assert.equal(http.header['X-Test'],'42')
assert.equal(http.timeout,2500)
assert.equal(Buffer.from(http.data).toString(),'你好🙂')
n.wait_for_result()
const answer=Buffer.from('ok🌏')
http.success({statusCode:201,header:{'X-Answer':'abc'},data:answer})
assert.deepEqual(n.response,[])
if(spatial)game.step(1/60)
else game.frame(1/60)
assert.deepEqual(n.response,[0,201,'X-Answer: abc','ok🌏',answer.length,29])
assert.deepEqual(n.awaited,[0,201,answer.toString('hex')])
if(process.argv[3]==='1'){
  assert.equal(n.open_peer('wss://test.invalid/ws'),0)
  socket.open({protocol:'test-v1'})
  socket.receive({data:'received🙂'})
  socket.receive({data:new Uint8Array([0,254,1]).buffer})
  assert.deepEqual(n.drain_peer(),['received🙂','00fe01'])
  assert.deepEqual(sent,['reply',[0,100,255]])
  assert.equal(n.peer.get_close_reason(),'bye')
}
host.network.dispose()
console.log('PASS',basename(dest),'Godot bytes and query parity, HTTP callbacks, await and SDK transport',sent.length?'including WebSocket':'')
