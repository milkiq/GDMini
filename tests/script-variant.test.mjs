import {test} from 'node:test'
import assert from 'node:assert/strict'
import {GDJSON,RandomStream,Color,Vector2,arithmeticKind,arrayAssign,arrayDuplicate,arrayJoinCopy,arrayPickRandom,packedInts,
  arrayFilter,arrayResize,arrayShuffle,arraySlice,formatSingle,formatText,formatValues,gdLambda,stringFind,typedArray,
  variantDivide,variantDivideInteger,variantFind,variantPickRandom,variantRemainder,variantShuffle} from '@gdmini/engine2d'

test('JSON orders original Dictionary keys and keeps duplicate textual keys, even __proto__',()=>{
  const data=new Map([['2','two'],[10,'ten'],[true,1],[2,'int'],[false,0],['__proto__',new Map([['z',7],['a',2]])]])
  assert.equal(GDJSON.stringify(data),'{"false":0,"true":1,"2":"int","10":"ten","2":"two","__proto__":{"a":2,"z":7}}')
  assert.equal(GDJSON.stringify(data,'',false),'{"2":"two","10":"ten","true":1,"2":"int","false":0,"__proto__":{"z":7,"a":2}}')
  assert.equal(GDJSON.stringify(new Map([['2',2],['10',10],['🐦',0],['\ue000',1]])),'{"10":10,"2":2,"\ue000":1,"🐦":0}')
  const keys=new Map([[[2,3],'xy'],[[1,8],'ab'],[new Map([['i',1]]),'dict'],[true,'ok'],[-4,'neg']])
  assert.equal(GDJSON.stringify(keys),'{"true":"ok","-4":"neg","{ \\"i\\": 1 }":"dict","[1, 8]":"ab","[2, 3]":"xy"}')
  assert.deepEqual([...data.keys()],['2',10,true,2,false,'__proto__'])
  const parsed=GDJSON.parse_string(GDJSON.stringify(data))
  assert.equal(parsed.get('2'),'two')
  assert.equal(parsed.get('__proto__').get('z'),7)
  assert.equal(GDJSON.parse_string('{"broken":}'),null)
  data.set('cycle',data)
  assert.throws(()=>GDJSON.stringify(data),RangeError)
})

test('dynamic division uses the recorded numeric kind and guards ambiguous or invalid operands',()=>{
  assert.equal(variantDivideInteger(5,2,'int'),2)
  assert.equal(variantDivideInteger(-5,2,'int'),-2)
  assert.equal(variantDivideInteger(-1,2,'int'),0)
  assert.equal(variantDivideInteger(5,2,'float'),2.5)
  assert.equal(variantDivide(5,2,arithmeticKind('int','float')),2.5)
  assert.equal(variantDivide(5,2,arithmeticKind('float','int')),2.5)
  assert.equal(variantDivide(5,2,arithmeticKind('int','int')),2)
  assert.throws(()=>variantDivide(5,2),/Ambiguous/)
  assert.throws(()=>variantDivide('5',2,'int'),TypeError)
  assert.throws(()=>variantDivide(3,0,'int'),RangeError)
  assert.throws(()=>variantDivide(1.5,2,'int'),RangeError)
  assert.throws(()=>variantRemainder(5,2,'float'),TypeError)
  assert.throws(()=>variantRemainder(5,2),TypeError)
  assert.equal(variantRemainder(-5,2,'int'),-1)
  assert.throws(()=>variantRemainder(5,0,'int'),RangeError)
  assert.deepEqual(variantDivideInteger(new Vector2(5,-5),2),new Vector2(2.5,-2.5))
})

test('typed Array.resize creates fresh default elements and assign preserves aliases',()=>{
  for(const [type,value] of [['int',0],['float',0],['bool',false],['String',''],['StringName',''],
      ['NodePath',''],['Vector2',new Vector2()],['Color',new Color()],['Node',null],['Dictionary',new Map()],['Array',[]]]){
    const a=typedArray([],type)
    assert.equal(arrayResize(a,2),0)
    assert.deepEqual(a,[value,value])
    if(value&&typeof value==='object')assert.notEqual(a[0],a[1])
  }
  const a=typedArray([5,7],'int'),alias=a
  arrayAssign(a,a)
  arrayAssign(a,alias)
  assert.deepEqual(alias,[5,7])
  assert.throws(()=>arrayAssign(a,{}),TypeError)
  assert.deepEqual(a,[5,7])
  const filtered=arrayFilter(a,gdLambda(null,v=>v===5))
  for(const copy of [a,arrayDuplicate(a),arrayDuplicate(a,true),arraySlice(a,0),filtered,arrayJoinCopy(a,typedArray([8],'int'))]){
    assert.equal(arrayResize(copy,-1),1)
    assert.equal(arrayResize(copy,1),0)
    assert.equal(arrayResize(copy,3),0)
    assert.deepEqual(copy,[5,0,0])
  }
  const plain=arrayJoinCopy(typedArray([],'int'),[])
  arrayResize(plain,2)
  assert.deepEqual(plain,[null,null])
})

test('Godot 4.8 Array shuffle and pick_random consume the game stream in order',()=>{
  const random=new RandomStream(123),other=new RandomStream(123)
  for(const [shuffle,pick] of [[arrayShuffle,arrayPickRandom],[variantShuffle,variantPickRandom]]){
    random.seed(123)
    const a=[1,2,3,4,5,6,7,8,9]
    shuffle(a,random)
    assert.deepEqual(a,[9,3,2,5,1,7,4,6,8])
    assert.equal(pick(a,random),9)
    assert.equal(random.randf(),0.10510976612567902)
  }
  arrayShuffle([],other)
  assert.equal(arrayPickRandom([],other),null)
  assert.equal(other.randf(),0.9415164589881897)
  other.seed(123)
  arrayShuffle([1],other)
  assert.equal(arrayPickRandom([1],other),1)
  assert.equal(other.randf(),0.44609588384628296)
  assert.throws(()=>variantShuffle({shuffle(){}},other),TypeError)
  assert.throws(()=>variantPickRandom('abc',other),TypeError)
  assert.throws(()=>variantShuffle(packedInts([1,2]),other),TypeError)
  assert.throws(()=>variantPickRandom(packedInts([1]),other),TypeError)
})

test('Variant.find and String.find use Unicode code points for offsets and results',()=>{
  for(const find of [variantFind,stringFind]){
    assert.equal(find('🐦b','b'),1)
    assert.equal(find('🐦b🐦b','b',2),3)
    assert.equal(find('a🐦b🐦b','🐦b',-1),3)
    assert.equal(find('🐦b','b',-3),-1)
    assert.equal(find('🐦b',''),-1)
    assert.throws(()=>find('abc','a',0.5),RangeError)
  }
  assert.equal(variantFind(['b','a','b'],'b',1),2)
  assert.throws(()=>variantFind({find(){return 0}},'b'),TypeError)
  assert.throws(()=>variantFind('abc',5),TypeError)
})

test('percent formatting separates sign, padding and precision, rejecting unsupported input',()=>{
  assert.equal(formatSingle('%04d',-3),'-003')
  assert.equal(formatSingle('%+d',4),'+4')
  assert.equal(formatSingle('%+05d',0),'+0000')
  assert.equal(formatSingle('%8s','🐦b'),'      🐦b')
  assert.equal(formatText('%% %s','$&'),'% $&')
  assert.equal(formatValues('%+6d|%-5d|%+09.2f|%-8s|%%',[-3,4,-3.125,'🐦b']),'    -3|4    |-00003.13|🐦b      |%')
  assert.equal(formatValues('%05.0f %04X %o',[4.5,-19,8]),'00005 -013 10')
  for(const fmt of ['%q','%i','%#d','% d','%','%*.*f']){
    assert.throws(()=>formatSingle(fmt,3),/Unsupported or incomplete/)
  }
  assert.throws(()=>formatSingle('%d','3'),TypeError)
  assert.throws(()=>formatSingle('%f',{valueOf(){return 1}}),TypeError)
  assert.throws(()=>formatSingle('%f',Infinity),TypeError)
  assert.throws(()=>formatSingle('%%',1),/Unused/)
  assert.throws(()=>formatValues('%d %d',[1]),/Missing/)
  assert.throws(()=>formatValues('%s',['a','b']),/Unused/)
})
