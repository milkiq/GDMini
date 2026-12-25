import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import path from 'node:path'
import {InputEventScreenTouch, Vector2, CharacterBody2D, Timer, boot} from '@gdmini/engine2d'
const base=process.argv[2]
const read=name=>import(pathToFileURL(path.join(base,name,'report/generated.mjs')).href)
const flight=(await read('flight')).createGame()
assert.ok(flight.tree.root instanceof CharacterBody2D)
assert.equal(flight.tree.root.move_and_slide,CharacterBody2D.prototype.move_and_slide)
const scene=await read('switch')
const stage=scene.createGame()
const root=stage.tree.root
assert.ok(root.get_node('Pulse') instanceof Timer)
assert.equal(root.token,root.get_node('Marker'))
assert.notEqual(root.get_node('Goal'),root.token)
stage.tree.inputEvent(new InputEventScreenTouch(new Vector2(20,90),1,true))
stage.tree.physicsStep()
assert.equal(root.direction,-1)
assert.equal(root.token.position.x,98.5)
const other=scene.createGame()
assert.equal(other.tree.root.direction,1)
const sprite=await read('textures')
let ready=false,loads=0
const game=await boot({loadImage:async()=>{loads++;ready=true},start:()=>assert.ok(ready),present:()=>{}},sprite.assets,sprite.createGame)
assert.equal(loads,1)
const draw=game.frame(0)
assert.equal(game.tree.root.get_node('One').texture,game.tree.root.get_node('Two').texture)
assert.notEqual(game.tree.root.get_node('One').texture,sprite.createGame().tree.root.get_node('One').texture)
assert.equal(draw.length,2)
assert.equal(draw[0].texture.asset,draw[1].texture.asset)
let started=false
await assert.rejects(boot({loadImage:()=>Promise.reject(Error('offline')),start:()=>{started=true}},sprite.assets,sprite.createGame),/offline/)
assert.equal(started,false)
console.log('PASS public class identity, shared method, scene ownership, input, timer, shared assets and failure gating')
const result=(await read('returns')).createGame().tree.root
for(const n of [-11.9, -1.5, -0.75, 0, 0.95, 0.99999, 1.5, 11.9, 2000000000.999])
  assert.equal(result.chop(n),Math.trunc(n)||0)
for(const n of [Number.MAX_SAFE_INTEGER+1,NaN,Infinity])assert.throws(()=>result.chop(n),RangeError)
console.log('PASS typed return values, sign, negative zero and out-of-range rejection')
