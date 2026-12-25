import assert from 'node:assert/strict'
import {
  GDObject,Signal,dispose,defer,gdStart,gdLambda,gdCall,gdCount,gdBind,gdUnbind,gdCallDeferred,
  methodCallable,callableValid,dictionary,dictionaryAt,dictionarySet,dictionaryGet,
  arrayFind,arrayWrite,arrayDuplicate,arrayAppendAll,Vector2,integerBits
} from '@gdmini/engine2d'

class Script extends GDObject{
  queue=[]
  notes=[];
  [defer](f){this.queue.push(f)}
  add(a,b){this.notes.push(a+b);return a+b}
}
const sender=new GDObject(),owner=new Script(),gate=new Signal(sender)
const log=[]
function* nested(){log.push('nested');return (yield gate)+1}
function* main(){
  const immediate=yield 12
  log.push(immediate)
  const delayed=yield gdStart(owner,nested())
  log.push(delayed)
  const many=yield gate
  log.push(many)
}
gdStart(owner,main())
assert.deepEqual(log,[12,'nested'])
gate.connect(()=>log.push('regular'))
gate.emit(23)
assert.deepEqual(log,[12,'nested',24,'regular'])
gate.emit(3,4)
assert.deepEqual(log,[12,'nested',24,'regular','regular',[3,4]])
gate.emit()
assert.equal(log.length,7)
const receiver=new Script()
gdStart(receiver,(function*(){yield gate;assert.fail('freed script resumed')})())
receiver[dispose]()
gate.emit(9)
const other=new Signal(sender)
gdStart(owner,(function*(){yield other;assert.fail('freed sender resumed')})())
sender[dispose]()
other.emit()

const fn=methodCallable(owner,'add'),tail=gdBind(fn,8),ignore=gdUnbind(tail,1)
assert.equal(gdCount(ignore),2)
assert.equal(gdCall(ignore,4,300),12)
assert.equal(gdCall(gdBind(tail,7)),15)
assert.throws(()=>gdCall(ignore,1),/argument count/)
assert.throws(()=>gdCall(()=>1),/Unlinked Callable/)
assert.throws(()=>gdUnbind(tail,-1),/Invalid unbind/)
const test=new Signal()
test.connect(ignore)
assert.ok(test.is_connected(fn))
assert.throws(()=>test.connect(gdBind(fn,1)),/duplicate/)
test.disconnect(gdBind(fn,2))
assert.ok(!test.is_connected(ignore))
const a=gdLambda(owner,function(value){this.notes.push(value)})
const b=gdLambda(null,(x,y)=>x+y,2)
test.connect(a)
gdCallDeferred(owner,tail,6)
owner[dispose]()
owner.queue.shift()()
assert.ok(!callableValid(fn)&&!callableValid(tail)&&!callableValid(a)&&!test.is_connected(a))
assert.equal(gdCall(b,3),5)
assert.throws(()=>gdCall(a,3),/Invalid Callable/)
assert.deepEqual(owner.notes,[12,15])

const dict=dictionary('__proto__',4,'constructor',null,2,'two')
dictionarySet(dict,'2','string')
assert.equal(dictionaryAt(dict,2),'two')
assert.equal(dictionaryAt(dict,'2'),'string')
assert.equal(dictionaryGet(dict,'constructor',8),null)
assert.equal(dictionaryGet(dict,'absent',7),7)
assert.equal(dictionaryAt(dict,'__proto__'),4)
assert.throws(()=>dictionaryAt(dict,'missing'),/Missing Dictionary/)
assert.throws(()=>dictionarySet(dict,{},1),/Dictionary key/)
assert.throws(()=>dictionarySet(dict,()=>1,1),/Dictionary key/)
assert.throws(()=>dictionarySet(dict,1.25,1),/Dictionary key/)
const structured=dictionary([1,2],1,new Map([['data',[3,4]]]),2)
dictionarySet(structured,[1,2],9)
assert.equal(structured.size,2)
assert.equal(dictionaryAt(structured,[1,2]),9)
assert.equal(dictionaryGet(structured,new Map([['data',[3,4]]])),2)
const cyclicKey=[],otherKey=[]
cyclicKey.push(cyclicKey);otherKey.push(otherKey)
assert.throws(()=>dictionaryGet(dictionary(cyclicKey,1),otherKey),/cyclic/)
const values=[new Vector2(1,2),new Vector2(2,3)]
assert.equal(arrayFind(values,new Vector2(2,3)),1)
const copy=arrayDuplicate(values)
arrayWrite(values,-1,5)
assert.ok(copy[1] instanceof Vector2)
assert.throws(()=>arrayWrite(values,-3,0),/bounds/)
arrayAppendAll(values,values)
assert.equal(values.length,4)
assert.equal(values[1],values[3])
for(const [x,y] of [[2**42+1,2**43+7],[-(2**47)+1,2**40+4],[17,-231]]){
  const a=BigInt(x),b=BigInt(y)
  for(const [op,result] of [['&',a&b],['|',a|b],['^',a^b]])
    assert.equal(integerBits(x,y,op),Number(result))
}
console.log('PASS signal lifetime, nested coroutines, callable identity, isolated keys and typed collections')
