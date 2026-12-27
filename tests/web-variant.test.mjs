import test from 'node:test'
import assert from 'node:assert/strict'
import {GDJSON,Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,Quaternion,Transform2D,Color,Rect2,Rect2i,
  Node,tagCollection,collectionTag,markPacked,packedType,str_to_var,var_to_str,var_to_bytes,bytes_to_var,
  byteDecodeVar,byteEncodeVar,byteHasVar,byteDecodeVarSize} from '@gdmini/engine2d'

test('the JSON reader preserves source, insertion order, floats, trailing commas and line diagnostics',()=>{
  const reader=new GDJSON()
  const original='{"b": [1, -0, 1.2,], "1": "hello\nworld", "0": "\\ud83d\\ude00", "__proto__": true,}'
  assert.equal(reader.parse(original,true),0)
  const data=reader.get_data()
  assert.ok(data instanceof Map)
  assert.deepEqual([...data.keys()],['b','1','0','__proto__'])
  assert.equal(data.get('0'),'😀')
  assert.equal(data.get('1'),'hello\nworld')
  assert.equal(GDJSON.stringify(data.get('b')),'[1.0,0.0,1.2]')
  assert.equal(reader.parse('{"b":\n\n?}'),43)
  assert.equal(reader.get_error_line(),2)
  assert.equal(reader.get_error_message(),'Unexpected character')
  assert.equal(reader.get_parsed_text(),original)
  assert.equal(reader.data,data)
  assert.equal(reader.parse('[] []'),43)
  assert.equal(reader.data,null)
  assert.equal(reader.parse('null'),0)
  assert.equal(reader.get_error_line(),0)
  assert.equal(reader.get_error_message(),"Expected 'EOF'")
  assert.equal(GDJSON.stringify(Infinity),'1e99999')
  assert.equal(GDJSON.stringify(-Infinity),'-1e99999')
  assert.equal(GDJSON.stringify(NaN),'null')
  assert.equal(GDJSON.stringify(1.25e-8,'',true,true),'1.25e-08')
  assert.equal(reader.parse('['.repeat(3000)+']'.repeat(3000)),6)
  for(const text of ['"\\udc11"','"\\ud133\\ud888"','"\\uZZZZ"','[1 2]','{"a":', '1 2'])
    assert.equal(GDJSON.parse_string(text),null)
})

test('native JSON, Variant text and Variant bytes round-trip typed containers and every packed type',()=>{
  const values=[new Vector2(1,2),new Vector2i(-2,3),new Vector3(4,-1,8),new Vector3i(7,6,5),
    new Vector4(1,2,3,4),new Vector4i(-1,2,3,-134217728),new Quaternion(.5,.5,.5,.5),new Rect2(),new Rect2i(),
    new Color(.5,.25,.125,1),new Transform2D(),tagCollection([1,2.5,3],'Array[float]'),
    tagCollection(new Map([['n',3]]),'Dictionary[String,int]')]
  const lists=[[0,15,255],[-1234,2345],[2**40,-(2**42)],[.5,1.25],[-3.25,Math.PI],['你好','🙂'],
    [new Vector2(2,3)],[new Vector3(2,3,4)],[new Color(1,.25,.75,1)],[new Vector4(2,3,4,5)]]
  values.push(...lists.map((xs,i)=>markPacked(xs,29+i)))
  for(const value of values){
    const variants=[bytes_to_var(var_to_bytes(value)),str_to_var(var_to_str(value)),
      GDJSON.to_native(GDJSON.parse_string(GDJSON.stringify(GDJSON.from_native(value),'',true,true)))]
    for(const other of variants){
      assert.deepEqual(other,value,var_to_str(value))
      assert.equal(collectionTag(other),collectionTag(value))
      if(Array.isArray(value))assert.equal(packedType(other),packedType(value))
    }
  }
})

test('truncation never returns a partial object and writes outside the buffer are atomic',()=>{
  const value=new Map([['answer',[1,2,3]],['data',markPacked(['abc','😃'],34)],['position',new Vector2(1,2)]])
  const bytes=var_to_bytes(value),target=Array(bytes.length+9).fill(42)
  assert.equal(byteEncodeVar(target,10,value),-1)
  assert.ok(target.every(x=>x===42))
  assert.equal(byteEncodeVar(target,3,value),bytes.length)
  assert.equal(byteHasVar(target,3),true)
  assert.equal(byteDecodeVarSize(target,3),bytes.length)
  assert.deepEqual(byteDecodeVar(target,3),value)
  assert.deepEqual(target.slice(-6),Array(6).fill(42))
  for(let i=0;i<bytes.length;i++){
    const short=bytes.slice(0,i)
    assert.equal(bytes_to_var(short),null)
    assert.equal(byteHasVar(short,0),false)
    assert.equal(byteDecodeVarSize(short,0),0)
  }
  for(const index of [-1,.1,Infinity,NaN,bytes.length])assert.equal(byteHasVar(bytes,index),false)
})

test('object flags, script names, oversized lengths, cycles and inconsistent type declarations are rejected',()=>{
  const bad=new Map([['type','Object'],['class','Node'],['props',[]]])
  assert.equal(GDJSON.to_native(bad),null)
  assert.throws(()=>GDJSON.to_native(bad,true),/object/)
  assert.throws(()=>GDJSON.from_native(new Node(),true),/object/)
  assert.equal(GDJSON.to_native(new Map([['type','Array'],['elem_type','res://script.gd'],['args',[]]])),null)
  assert.equal(GDJSON.to_native(new Map([['type','Array'],['elem_type','int'],['args',['s:no']]])),null)
  for(const text of ['Object(Node)', 'Resource("res://item.tres")', 'Array[int](["bad"])',
    'Dictionary[String,Vector2]({"x": 3})','Array[Node]([])','[1,2] junk'])
    assert.equal(str_to_var(text),null)
  assert.throws(()=>var_to_bytes(tagCollection(['wrong type'],'Array[int]')))
  const invalid=var_to_bytes(tagCollection(['wrong type'],'Array[String]'))
  invalid[4]=2 // Declare int while the payload is a String.
  for(const bytes of [invalid,[24,0,0,0,0,0,0,0],[28,0,0,0,255,255,255,255],[4,0,0,0,255,255,255,255]])
    assert.equal(byteHasVar(bytes,0),false)
  const list=[]
  list.push(list)
  assert.throws(()=>GDJSON.stringify(list),RangeError)
  assert.equal(GDJSON.from_native(list),null)
  assert.throws(()=>var_to_str(list))
  assert.throws(()=>var_to_bytes(list))
})
