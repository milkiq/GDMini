import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve,basename} from 'node:path'
import {pathToFileURL} from 'node:url'
import {saveStorage} from '../hosts/storage.mjs'

const dest=resolve(process.argv[2]),spatial=basename(dest)==='webgl3d'
const expected=JSON.parse(readFileSync(resolve(dest,'../expected.json'),'utf8'))
const api=await import(pathToFileURL(resolve(dest,'payload/game.mjs')))
const records=new Map()
const sdk={getStorageSync:k=>records.get(k)??'',setStorageSync:(k,v)=>records.set(k,v),
  removeStorageSync:k=>records.delete(k),getStorageInfoSync:()=>({keys:[...records.keys()]})}
function start(){
  const host={storage:saveStorage(sdk,spatial)}
  const game=spatial?api.createGame(host).startGame():api.createGame(undefined,undefined,host)
  return spatial?game.tree.current_scene:api.entryNode(game.tree.root)
}
const node=start()
assert.deepEqual(node.binary_case(),expected[0])
assert.deepEqual(node.text_case('b.csv'),expected[1])
assert.deepEqual(node.dir_case(),expected[2])
assert.deepEqual(start().persisted(),expected[3])
assert.deepEqual(node.config_case(),expected[4])
assert.deepEqual(node.variant_case(),expected[5])
assert.deepEqual(node.packed_case(),expected[6])
assert.deepEqual(node.scene_case(),expected[7])
console.log('PASS',basename(dest),'Godot 4.8 binary files, CSV, ConfigFile, Variant text and persistent SDK directories')
