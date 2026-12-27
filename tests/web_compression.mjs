import assert from 'node:assert/strict'
import {Buffer} from 'node:buffer'
import {readFileSync,writeFileSync} from 'node:fs'
import {basename,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {inflateSync,gunzipSync} from 'node:zlib'
import {saveStorage} from '../hosts/storage.mjs'

const dest=resolve(process.argv[2]),readerOnly=basename(dest).startsWith('reader-')
const renderer=basename(dest).replace(/^reader-/,''),spatial=renderer==='webgl3d'
const read=key=>readFileSync(resolve(dest,'../stock',key))
const output=(key,bytes)=>writeFileSync(resolve(dest,'../reverse',renderer+key),Buffer.from(bytes))
const expected=JSON.parse(read('expected.json'))
// Keep the fixture's Node Buffer private. Mini-game VMs need none of the
// host-provided encoders, compression streams or base64 functions.
for(const name of ['Buffer','TextEncoder','TextDecoder','atob','btoa','CompressionStream','DecompressionStream'])
  Object.defineProperty(globalThis,name,{value:undefined,configurable:true})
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
if(readerOnly){
  assert.equal(node.read(),'关卡 🎮')
  console.log('PASS',renderer,'standalone ZIPReader')
  process.exit(0)
}
const raw=read('input.bin')
const asPacked=buffer=>node.from_hex(buffer.toString('hex'))
const data=asPacked(raw)
assert.deepEqual(node.byte_case(),expected.bytes)
for(const mode of [0,1,3]){
  const stream=asPacked(read('stock'+mode+'.bin'))
  assert.deepEqual(Buffer.from(node.decoded(stream,raw.length,mode)),raw)
  const encoded=node.encoded(data,mode)
  assert.deepEqual(Buffer.from(node.decoded(encoded,raw.length,mode)),raw)
  output('-'+mode+'.bin',encoded)
  if(mode!==0){
    assert.deepEqual((mode===1?inflateSync:gunzipSync)(Buffer.from(encoded)),raw)
    assert.deepEqual(Buffer.from(node.dynamic_bytes(stream,raw.length,mode)),raw)
    assert.deepEqual(node.dynamic_bytes(stream,raw.length-1,mode),[])
    assert.deepEqual(node.dynamic_bytes(stream,-1,4-mode),[])
    assert.deepEqual(node.decoded(stream,raw.length-1,mode),[])
    stream[stream.length-1]^=1
    assert.deepEqual(node.dynamic_bytes(stream,-1,mode),[])
  }
  assert.deepEqual(node.save_case(data,mode),expected.saves[String(mode)])
  assert.deepEqual(Buffer.from(start().persisted()),raw)
  output('-'+mode+'.gcpf',node.saved_bytes())
  assert.deepEqual(Buffer.from(node.declared_bytes('res://data'+mode+'.gcpf')),raw)
}
for(const size of [1,15,16,264,65535,65536]){
  const short=raw.subarray(0,size)
  const stream=asPacked(read('fast'+size+'.bin'))
  assert.deepEqual(Buffer.from(node.decoded(stream,size,0)),short)
  output('-fast'+size+'.bin',node.encoded(asPacked(short),0))
}
for(const mode of [2,4,100]){
  assert.deepEqual(node.encoded(data,mode),[])
  assert.deepEqual(node.decoded(data,100,mode),[])
  assert.deepEqual(node.rejected_save(mode),[true,2])
}
assert.equal(node.user_file('slot.gcpf'),raw.length+4)
assert.deepEqual([node.save_progress(),start().load_progress()],expected.progress)
output('-progress.gcpf',node.progress_bytes())
for(const name of ['../slot.gcpf','.hidden','a//b','missing','slot.gcpf/'])assert.equal(node.user_file(name),-1)
assert.deepEqual(Buffer.from(node.linked_file()),raw)
assert.deepEqual(Buffer.from(node.linked_bytes()),raw)
assert.equal(node.declared_file('res://stock.gcpf'),-1)
assert.equal(node.declared_file('res://data1.gcpf'),raw.length)
assert.deepEqual(node.make_zip(data),expected.pack)
assert.equal(node.user_zip('save.zip'),0)
assert.equal(node.user_zip('../save.zip'),1)
assert.equal(node.user_zip('slot.gcpf'),1)
assert.equal(node.user_file('save.zip'),-1)
assert.deepEqual(start().read_zip(),expected.reader)
assert.deepEqual(Buffer.from(node.linked_zip()),Buffer.concat([Buffer.from('part:'),raw]))
assert.equal(node.probed_zip(),true)
assert.deepEqual(node.declared_zip('res://foreign.zip'),expected.foreign)
for(const path of ['res://stock.zip','res://other.zip','res://main.gd','res://../other.zip','user://../evil.zip'])
  assert.deepEqual(node.declared_zip(path),[1])
output('.zip',node.zip_bytes())
console.log('PASS',renderer,'stock streams, GCPF, ZIP, SDK persistence, scope and malformed data')
