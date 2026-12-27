// Run standalone for closed dispatch and invalid-input checks. With a payload
// and case list, only the minified project values participate in the replay.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

function unpack(v){
  if(!v||typeof v!=='object')return v
  if(Array.isArray(v))return v.map(unpack)
  if('basis' in v)return [unpack(v.basis),unpack(v.origin)]
  if('normal' in v)return [unpack(v.normal),v.d]
  if('position' in v)return [unpack(v.position),unpack(v.size)]
  if('w' in v)return [v.x,v.y,v.z,v.w].map(unpack)
  if('z' in v)return [v.x,v.y,v.z].map(unpack)
  if('x' in v)return [v.x,v.y]
  throw Error('Unexpected spatial probe value')
}

if(process.argv[2]){
  const pkg=await import(pathToFileURL(process.argv[2]))
  const calls=JSON.parse(readFileSync(process.argv[3],'utf8'))
  const game=pkg.entryNode?pkg.createGame():pkg.createGame({}).startGame()
  const node=pkg.entryNode?pkg.entryNode(game.tree.root):game.tree.current_scene
  console.log(JSON.stringify(calls.map(([name,args])=>unpack(node[name](...args)))))
}else{
  const {Quaternion,Vector3,markPacked,packedType}=await import('../dist/value.js')
  const {SpatialGame}=await import('../dist/spatial/runtime.js')
  const {AABB,Basis,Plane,Transform3D}=await import('../dist/space-math.js')
  const {Projection,projectionTransform}=await import('../dist/projection-math.js')
  const spatial=await import('../dist/spatial/math.js')
  const {binary,makeValue,updated}=await import('../dist/spatial/values.js')
  const {bytes_to_var,var_to_bytes}=await import('../dist/variant-binary.js')
  const {str_to_var,vectorInfo}=await import('../dist/variant-text.js')
  const {toNative}=await import('../dist/json-native.js')
  const scene={nodes:[{name:'Root',path:'.',type:'Node3D',props:[]}],connections:[]}
  const game=new SpatialGame({
    project:{fps:60,entry:'scene',width:320,height:180},autoloads:[],scenes:{scene},lineage:{},
    textures:{},catalog:{},aliases:{},translations:{},dataFiles:{}
  },{classes:[],bind:()=>[]}).startGame()
  const v=new Vector3(1,2,3),q=new Quaternion(),b=new Basis(),t=new Transform3D(b,v)
  const a=new AABB(v,v),p=new Plane(v,1)
  const j=projectionTransform(t)
  const handle=makeValue('RID')
  const issued=new spatial.RID(42)
  assert.equal(game.call(issued,'get_id'),42)
  assert.equal(game.call(issued,'is_valid'),true)
  assert.equal(game.call(handle,'get_id'),0)
  assert.equal(game.call(handle,'is_valid'),false)
  assert.equal(makeValue('RID',handle),handle)
  assert.throws(()=>makeValue('RID',12),TypeError)
  assert.throws(()=>game.call(handle,'get_id',0),TypeError)
  for(const rid of [handle,issued])for(const field of ['id','equals','constructor','__proto__','toString']){
    assert.throws(()=>game.get(rid,field),TypeError)
    assert.throws(()=>game.set(rid,field,1),TypeError)
    assert.throws(()=>game.call(rid,field),TypeError)
  }
  for(const C of [Basis,Transform3D,AABB,Plane])assert.equal(spatial[C.name],C)
  for(const value of [q,b,t,a,p]){
    for(const key of ['constructor','__proto__','matrix','transform','rotation','equals','toString']){
      assert.throws(()=>game.call(value,key),TypeError)
      assert.throws(()=>game.get(value,key),TypeError)
    }
    assert.throws(()=>game.set(value,'__proto__',v))
    assert.equal(game.call(value,'is_finite'),true)
  }
  for(const key of [-1,0.5,3,NaN,'xy','origin']){
    assert.throws(()=>game.get(b,key))
    assert.throws(()=>updated(b,key,v))
  }
  for(const key of [-1,0.5,4,NaN,'xy','origin']){
    assert.throws(()=>game.get(q,key))
    assert.throws(()=>updated(q,key,0))
  }
  assert.throws(()=>updated(b,'x',q),TypeError)
  assert.throws(()=>updated(t,'basis',v),TypeError)
  assert.throws(()=>updated(p,'normal',1),TypeError)
  assert.throws(()=>updated(a,'end',0),TypeError)
  assert.throws(()=>game.call(a,'get_endpoint',8),RangeError)
  assert.throws(()=>game.call(b,'get_euler',6),RangeError)
  assert.throws(()=>game.call(Basis.from_scale(new Vector3()),'inverse'),RangeError)
  assert.throws(()=>makeValue('NotAVariant'),TypeError)
  for(const key of ['Plane','Quaternion','Basis','Transform3D','AABB','Projection'])
    assert.throws(()=>makeValue(key,{x:0,y:0,z:0,w:1}),TypeError)
  assert.throws(()=>binary('*',2,b),TypeError)
  assert.throws(()=>binary('*',2,t),TypeError)
  assert.throws(()=>binary('*',t,[v]),TypeError)
  assert.throws(()=>binary('+',q,2),TypeError)
  assert.throws(()=>game.get(j,4),RangeError)
  assert.throws(()=>game.call(j,'get_projection_plane',6),RangeError)
  assert.throws(()=>game.call(j,'constructor'),TypeError)
  assert.throws(()=>game.call(j,'equals',j),TypeError)
  assert.throws(()=>updated(j,'x',v),TypeError)
  assert.throws(()=>makeValue('Projection',b),TypeError)
  assert.deepEqual(game.call(j,'inverse'),projectionTransform(t.inverse()))
  assert.deepEqual(makeValue('Projection'),new Projection())
  const invalid=new Vector3(Infinity,0,0)
  for(const value of [new Quaternion(NaN),new Basis(invalid),new Transform3D(b,invalid),
    new Plane(v,NaN),new AABB(invalid,v)])assert.equal(game.call(value,'is_finite'),false)
  const packed=markPacked([v,new Vector3()],36)
  const shifted=binary('*',t,packed)
  assert.equal(packedType(shifted),36)
  assert.deepEqual(unpack(shifted),[[2,4,6],[1,2,3]])
  assert.deepEqual(binary('*',shifted,t),packed)
  assert.deepEqual(unpack(packed),[[1,2,3],[0,0,0]])
  assert.deepEqual(unpack(updated(a,'end',v)),[[1,2,3],[0,0,0]])
  assert.deepEqual(unpack(a),[[1,2,3],[1,2,3]])
  const matrix=new Basis(v,new Vector3(4,5,6),new Vector3(7,8,9))
  for(const [tag,value] of [[14,p],[15,q],[16,a],[17,matrix],[18,new Transform3D(matrix,v)],[19,j]]){
    const [type,fields]=vectorInfo(value)
    const wide=Buffer.alloc(4+8*fields.length)
    wide.writeUInt32LE(tag+65536)
    fields.forEach((x,i)=>wide.writeDoubleLE(x,4+8*i))
    assert.deepEqual(bytes_to_var(wide),value)
    assert.equal(bytes_to_var(wide.subarray(0,-1)),null)
    assert.equal(bytes_to_var(var_to_bytes(value).slice(0,-1)),null)
    assert.equal(str_to_var(type+'(1, 2, 3)'),null)
    assert.equal(toNative(new Map([['type',type],['args',fields.slice(1)]]),x=>x),null)
  }
  for(const type of ['Object','Callable','Signal','Resource','script:res://main.gd']){
    assert.equal(str_to_var(type+'(1, 2, 3, 4)'),null)
    assert.equal(toNative(new Map([['type',type],['args',[1,2,3,4]]]),x=>x),null)
  }
  for(const tag of [24,25,26]){
    assert.equal(bytes_to_var([tag,0,0,0,...Array(48).fill(0)]),null)
    assert.equal(bytes_to_var([28,0,1,0,tag,0,0,0,0,0,0,0]),null)
  }
  console.log('PASS closed spatial dispatch, invalid inputs, packed copies and data-only codecs')
}
