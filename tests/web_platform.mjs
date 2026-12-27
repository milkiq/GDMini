import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve,basename} from 'node:path'
import {pathToFileURL} from 'node:url'
import {pollGamepads} from '../hosts/gamepads.mjs'

const dest=resolve(process.argv[2]),spatial=basename(dest)==='webgl3d'
const expected=JSON.parse(readFileSync(resolve(dest,'../expected.json'),'utf8'))
const api=await import(pathToFileURL(resolve(dest,'payload/game.mjs')))
const game=spatial?api.createGame({}).startGame():api.createGame()
const node=spatial?game.tree.current_scene:api.entryNode(game.tree.root)
function match(a,b){
  assert.equal(a.length,b.length)
  for(let i=0;i<a.length;i++){
    if(typeof b[i]==='number')assert.ok(Math.abs(a[i]-b[i])<1e-6,JSON.stringify({a,b,i}))
    else assert.deepEqual(a[i],b[i])
  }
}
match(node.dates(),expected[0])
match(node.setup(),expected[1])
for(const [i,params] of [[0,0],[.2,.1],[.45,.65],[1,.7]].entries())match(node.move_case(...params),expected[2+i])
assert.deepEqual(node.dispatch_key(true),[true,true,true,true,1])
assert.deepEqual(node.dispatch_key(false),[false,false,false,false,1])
const state=game.tree.input
// The host and the bundled game may come from different SDK builds. A host
// snapshot uses the public ActionState API to avoid cross-module instanceof.
const adapter={joyConnect:(...a)=>state.joyConnect(...a),joyMotion:(...a)=>state.joyMotion(...a),
  joyButton:(...a)=>state.joyButton(...a),joyDisconnect:(...a)=>state.joyDisconnect(...a)}
const poll=pollGamepads(adapter)
poll([{index:1,id:'virtual pad',connected:true,mapping:'standard',axes:[.2,0],buttons:[{pressed:true,value:1}]}])
match(node.pad_info(),[1,.2,true,'virtual pad'])
match(node.read_axes(),[0,0,.2,0,0,.2,false])
poll([])
match(node.pad_info(),[0,0,false,''])
console.log('PASS',basename(dest),'Time, dynamic InputMap, action vector parity, keyboard dispatch and raw gamepad readings')
