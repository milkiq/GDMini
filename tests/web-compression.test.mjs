import test from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync,gunzipSync,deflateSync,inflateSync,deflateRawSync} from 'node:zlib'
import {byteCompress,byteDecompress,byteDecompressDynamic,packedType,FileAccess,UserFiles,
        ZIPReader,ZIPPacker} from '@gdmini/engine2d'

const MiB=1024*1024
const binary=Buffer.from('123456789')
function empty(value){
  assert.equal(packedType(value),29)
  assert.deepEqual(value,[])
}

test('packed zlib and gzip streams interoperate with Node, including exact output limits',()=>{
  for(const [mode,encode,decode] of [[1,deflateSync,inflateSync],[3,gzipSync,gunzipSync]]){
    for(const size of [1,15,16,257,16383,16384,16385,32768,65537]){
      const raw=Buffer.from(Array.from({length:size},(_,i)=>(i*73+i%11)&255))
      const encoded=byteCompress([...raw],mode)
      assert.equal(packedType(encoded),29)
      assert.deepEqual(decode(Buffer.from(encoded)),raw)
      const stream=[...encode(raw)]
      for(const result of [byteDecompress(stream,size,mode),byteDecompress(stream,size+1,mode),
                           byteDecompressDynamic(stream,size,mode),byteDecompressDynamic(stream,-1,mode)]){
        assert.equal(packedType(result),29)
        assert.deepEqual(Buffer.from(result),raw)
      }
      empty(byteDecompress(stream,size-1,mode))
      empty(byteDecompressDynamic(stream,size-1,mode))
    }
    empty(byteCompress([],mode))
    const stream=[...encode(binary)]
    for(let i=0;i<stream.length;i++)empty(byteDecompressDynamic(stream.slice(0,i),-1,mode))
    const bad=stream.slice()
    bad[bad.length-1]^=1
    for(const bytes of [bad,[...stream,0],[...stream,...stream],[...deflateRawSync(binary)],
                        [...(mode===1?gzipSync: deflateSync)(binary)],[NaN],[-1],[256],[0.5]]){
      empty(byteDecompress(bytes,99,mode))
      empty(byteDecompressDynamic(bytes,-1,mode))
    }
    for(const size of [0,NaN,Infinity,1.5,Number.MAX_SAFE_INTEGER+1]){
      empty(byteDecompress(stream,size,mode))
      empty(byteDecompressDynamic(stream,size,mode))
    }
    const bomb=[...encode(Buffer.alloc(8*MiB+1))]
    empty(byteDecompressDynamic(bomb,33,mode))
    empty(byteDecompressDynamic(bomb,-1,mode))
    empty(byteDecompress(bomb,8*MiB+1,mode))
  }
  for(const mode of [2,4,5,-1,1.25,'1']){
    empty(byteCompress([1],mode))
    empty(byteDecompress([1],10,mode))
    empty(byteDecompressDynamic([1],10,mode))
  }
})

test('default FastLZ supports padded short input, both wire levels and overlapping matches',()=>{
  for(const size of [1,2,15,16,17,32,264,265,65535,65536,132000]){
    const values=Array.from({length:size},(_,i)=>i%19)
    const encoded=byteCompress(values)
    assert.equal(encoded[0]>>5,size>=65536?1:0)
    assert.deepEqual(byteDecompress(encoded,size),values)
    if(size>16)empty(byteDecompress(encoded,size-1))
    empty(byteDecompressDynamic(encoded,-1))
  }
  assert.deepEqual(byteDecompress([0,7,224,6,0],16),Array(16).fill(7))
  for(const bad of [[255],[31,0],[0,1,224],[0,1,32,1],[32,1,224,255],[32,1,255,0,255,1]])
    empty(byteDecompress(bad,16))
})

function put(fs,path,bytes){
  const file=fs.open(path,FileAccess.WRITE)
  assert.equal(file.store_buffer(bytes),true)
  file.close()
}
test('GCPF files have bounded block tables, native padding, deferred writes and explicit errors',()=>{
  const fs=new UserFiles(),path='user://save.gcpf'
  for(const mode of [0,1,3]){
    for(const size of [0,1,15,16,4095,4096,4097,8192,131071]){
      const data=Array.from({length:size},(_,i)=>i%253)
      const before=fs.get_file_as_bytes(path)
      const file=FileAccess.open_compressed(path,2,mode,fs)
      assert.equal(file.store_buffer(data),true)
      file.flush()
      assert.deepEqual(fs.get_file_as_bytes(path),before)
      file.close()
      const bytes=Buffer.from(fs.get_file_as_bytes(path))
      assert.equal(bytes.toString('ascii',0,4),'GCPF')
      assert.equal(bytes.readUInt32LE(4),mode)
      assert.equal(bytes.readUInt32LE(8),4096)
      assert.equal(bytes.readUInt32LE(12),size)
      const input=FileAccess.open_compressed(path,1,0,fs)
      assert.equal(input.get_length(),size)
      assert.deepEqual(input.get_buffer(size),data)
      assert.equal(input.store_8(1),false)
      input.close()
    }
  }
  const data=Buffer.from(fs.get_file_as_bytes(path))
  for(const [offset,value,code] of [[0,0,15],[4,2,2],[8,0,16],[12,0xffffffff,16],
                                    [16,0,16],[16,0xffffffff,16],[data.length-4,0,16]]){
    const bad=Buffer.from(data)
    bad.writeUInt32LE(value,offset)
    put(fs,path,bad)
    assert.equal(FileAccess.open_compressed(path,1,1,fs),null)
    assert.equal(FileAccess.get_open_error(fs),code)
  }
  for(const [flags,mode] of [[3,0],[2,2],[2,4],[2,999]]){
    assert.equal(FileAccess.open_compressed(path,flags,mode,fs),null)
    assert.equal(fs.get_open_error(),2)
  }
  assert.equal(FileAccess.open_compressed('res://bad.bin',2,1,fs),null)
  assert.equal(fs.get_open_error(),10)
  for(const bad of ['user://../bad','user://bad//a','user://.hidden','C:/host','relative']){
    for(const flags of [1,2]){
      assert.equal(FileAccess.open_compressed(bad,flags,1,fs),null)
      assert.equal(fs.get_open_error(),10)
    }
  }
  put(fs,path,data)
  const oversized=FileAccess.open_compressed(path,2,1,fs)
  assert.equal(oversized.store_8(1),true)
  assert.equal(oversized.store_buffer(new Uint8Array(8*MiB)),false)
  assert.equal(oversized.store_8(2),false)
  assert.equal(oversized.get_error(),13)
  oversized.close()
  assert.deepEqual(Buffer.from(fs.get_file_as_bytes(path)),data)
  const short=FileAccess.open_compressed(path,2,0,fs)
  short.store_buffer([1,2,3])
  short.close()
  const truncated=Buffer.from(fs.get_file_as_bytes(path))
  truncated.writeUInt32LE(1,12)
  put(fs,path,truncated)
  assert.equal(FileAccess.open_compressed(path,1,0,fs),null)
  assert.equal(fs.get_open_error(),16)
})

// Independent ZIP32 fixture. The standard CRC-32 test vector is "123456789".
function archive({name='map.txt',flags=0,method=8,descriptor=0,data=binary,rawSize=data.length,
                  crc=0xcbf43926,comment='comment'}={}){
  const path=Buffer.from(name),body=method===0?data:deflateRawSync(data)
  if(descriptor)flags|=8
  const local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22)
  local.writeUInt32LE(0x04034b50)
  central.writeUInt32LE(0x02014b50)
  central.writeUInt16LE(0x314,4)
  const fields=Buffer.alloc(12)
  fields.writeUInt32LE(crc)
  fields.writeUInt32LE(body.length,4)
  fields.writeUInt32LE(rawSize,8)
  for(const [header,start] of [[local,4],[central,6]]){
    header.writeUInt16LE(20,start)
    header.writeUInt16LE(flags,start+2)
    header.writeUInt16LE(method,start+4)
    if(header===central||!descriptor)fields.copy(header,start+10)
    header.writeUInt16LE(path.length,start+22)
  }
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(1,8)
  end.writeUInt16LE(1,10)
  end.writeUInt32LE(central.length+path.length,12)
  end.writeUInt32LE(local.length+path.length+body.length+descriptor,16)
  end.writeUInt16LE(Buffer.byteLength(comment),20)
  return Buffer.concat([local,path,body,...(descriptor===16?[Buffer.from([80,75,7,8])]:[]),
    ...(descriptor?[fields]:[]),central,path,end,Buffer.from(comment)])
}

function combined(entries){
  const locals=[],directory=[]
  let size=0,offset=0
  for(const options of entries){
    const entry=archive({...options,comment:''})
    const cursor=entry.readUInt32LE(entry.length-6)
    const record=entry.subarray(cursor,-22)
    record.writeUInt32LE(offset,42)
    locals.push(entry.subarray(0,cursor))
    directory.push(record)
    offset+=cursor
    size+=record.length
  }
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length,8)
  end.writeUInt16LE(entries.length,10)
  end.writeUInt32LE(size,12)
  end.writeUInt32LE(offset,16)
  return Buffer.concat([...locals,...directory,end])
}

test('archive reads require canonical declared paths and bounded, consistent data records',()=>{
  const data=archive()
  const record={base64:data.toString('base64'),bytes:data.length,declared:true}
  const files={
    'res://ok.zip':record,
    'res://literal.zip':{...record,declared:false},
    'res://bad-flag.zip':{...record,declared:'yes'},
    'res://too-big.zip':{...record,bytes:9*MiB+1},
    'res://wrong-size.zip':{...record,bytes:data.length+1},
    'res://../escape.zip':record,
    'res://./bad.zip':record,
    'res://a//b.zip':record,
    'res://C:/host.zip':record
  }
  const reader=new ZIPReader(new UserFiles(undefined,'test',files))
  assert.equal(reader.open('res://ok.zip'),0)
  for(const key of Object.keys(files).slice(1)){
    assert.notEqual(reader.open(key,Symbol('linkedData')),0,key)
    assert.deepEqual(reader.get_files(),[])
  }
})

test('ZIPReader handles stored/deflated entries, descriptors, UTF-8 and independent read buffers',()=>{
  const fs=new UserFiles(),reader=new ZIPReader(fs),file='user://a.zip'
  assert.equal(reader.close(),1)
  for(const method of [0,8])for(const descriptor of [0,12,16]){
    put(fs,file,archive({method,descriptor,name:'levels/猫.txt',flags:0x800}))
    assert.equal(reader.open(file),0)
    assert.equal(packedType(reader.get_files()),34)
    const path='levels/猫.txt'
    assert.deepEqual(reader.get_files(),[path])
    assert.equal(reader.file_exists(path.toUpperCase()),false)
    assert.equal(reader.file_exists(path.toUpperCase(),false),true)
    assert.equal(reader.get_compression_level(path),6)
    assert.equal(reader.get_compression_level('missing'),-1)
    reader.read_file(path)[0]=123
    assert.deepEqual(reader.read_file(path.toUpperCase(),false),[...binary])
    empty(reader.read_file('missing'))
  }
  assert.equal(reader.open('user://missing.zip'),1)
  assert.deepEqual(reader.get_files(),[])
  assert.equal(reader.file_exists('levels/猫.txt'),false)
})

test('archive integrity, output caps, encryption, path and structural checks fail closed',()=>{
  const fs=new UserFiles(),reader=new ZIPReader(fs),file='user://a.zip'
  const sample=archive({descriptor:16})
  const here=sample.length-22-7,center=sample.readUInt32LE(here+16)
  function reject(data){
    put(fs,file,data)
    assert.equal(reader.open(file),1)
    assert.deepEqual(reader.get_files(),[])
  }
  for(let i=0;i<sample.length;i++)reject(sample.subarray(0,i))
  for(const [pos,mask] of [[0,1],[4,1],[30,32],[here+4,1],[here+8,1],[here+12,1],[here+16,1],
                            [center-1,1],[center+41,0xa0],[center+42,1],[center+10,1]]){
    const bytes=Buffer.from(sample)
    bytes[pos]^=mask
    reject(bytes)
  }
  for(const name of ['../escape','a/../../bad','C:/path','/root','a\\b','user://bad','x//y','a\0b',
                     'x/.hidden','name.','a'.repeat(97),Buffer.from([0xff,0xc2])])reject(archive({name}))
  for(const flags of [1,64,0x2000,0x8000])reject(archive({flags}))
  reject(archive({method:99}))
  reject(archive({rawSize:8*MiB+1}))
  const symlink=Buffer.from(sample)
  symlink[center+5]=0
  symlink[center+41]=0xa0
  reject(symlink)
  reject(combined([{name:'same'},{name:'same'}]))
  const capped=[{name:'level-1',rawSize:8*MiB},{name:'level-2',rawSize:8*MiB}]
  put(fs,file,combined(capped))
  assert.equal(reader.open(file),0)
  reject(combined([...capped,{name:'extra'}]))
  const many=Array.from({length:1024},(_,i)=>({name:'file-'+i,method:0}))
  put(fs,file,combined(many))
  assert.equal(reader.open(file),0)
  assert.equal(reader.get_files().length,1024)
  reject(combined([...many,{name:'too-many'}]))
  for(const bad of [archive({crc:0}),archive({method:0,crc:0}),archive({rawSize:8}),
                    archive({rawSize:10}),archive({data:Buffer.alloc(MiB),rawSize:9})]){
    put(fs,file,bad)
    assert.equal(reader.open(file),0)
    empty(reader.read_file('map.txt'))
  }
})

test('ZIPPacker commits only on close, protects existing saves on failure and never writes project paths',()=>{
  const fs=new UserFiles(),writer=new ZIPPacker(fs),reader=new ZIPReader(fs)
  const path='user://slot.zip'
  for(const bad of ['res://stage.zip','user://../save.zip','C:/host.zip','relative.zip','user://missing/x.zip'])
    assert.notEqual(writer.open(bad),0)
  assert.notEqual(writer.open(path,1),0)
  assert.equal(writer.open(path),0)
  assert.equal(writer.get_compression_level(),-1)
  writer.compression_level=10
  assert.equal(writer.get_compression_level(),-1)
  for(const name of ['../bad','/evil','x\\y','user://slot','a/../b','tmp/','C:/x',' x','x\0y','x\ud800'])
    assert.notEqual(writer.start_file(name),0)
  assert.notEqual(writer.write_file([1]),0)
  assert.equal(writer.add_directory('levels'),0)
  assert.equal(writer.add_directory('levels/'),20)
  writer.set_compression_level(9)
  assert.equal(writer.start_file('levels/a.bin'),0)
  const bytes=[1,2,3]
  assert.equal(writer.write_file(bytes),0)
  bytes[0]=0
  assert.equal(writer.write_file([4,5,6]),0)
  assert.equal(fs.file_exists(path),false)
  assert.equal(writer.close(),0)
  assert.equal(reader.open(path),0)
  assert.equal(reader.get_compression_level('levels/a.bin'),9)
  assert.deepEqual(reader.read_file('levels/a.bin'),[1,2,3,4,5,6])
  assert.equal(writer.open(path,2),0)
  assert.equal(writer.start_file('abc/xyz/data'),0)
  assert.equal(writer.close_file(),0)
  assert.equal(writer.close(),0)
  assert.equal(reader.open(path),0)
  assert.deepEqual(reader.get_files(),['levels/','levels/a.bin','abc/xyz/','abc/xyz/data'])
  const good=fs.get_file_as_bytes(path)
  assert.equal(writer.open(path),0)
  assert.equal(writer.start_file('invalid'),0)
  assert.notEqual(writer.write_file([256]),0)
  assert.notEqual(writer.close(),0)
  assert.deepEqual(fs.get_file_as_bytes(path),good)
  assert.equal(writer.open(path,2),0)
  assert.equal(writer.start_file('huge'),0)
  assert.notEqual(writer.write_file(new Array(8*MiB+1)),0)
  assert.notEqual(writer.close(),0)
  assert.deepEqual(fs.get_file_as_bytes(path),good)
  const broken=archive({crc:0})
  put(fs,path,broken)
  assert.notEqual(writer.open(path,2),0)
  assert.deepEqual(Buffer.from(fs.get_file_as_bytes(path)),broken)
})
