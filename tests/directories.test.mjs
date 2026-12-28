import assert from 'node:assert/strict'
import test from 'node:test'
import {DirAccess,FileAccess,UserFiles,TemporaryScope,dispose} from '@gdmini/engine2d'

function memory(){
  const values=new Map()
  return {values,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),
    removeItem:k=>values.delete(k),keys:()=>[...values.keys()]}
}

test('directory arrays sort by Unicode scalar and options belong to one cursor',()=>{
  const fs=new UserFiles(undefined,'one',{
    'res://.tools/settings':'','res://.cache':'','res://Zoo/one':'','res://stage2/one':'',
    'res://stage10/two':'','res://Z':'','res://a':'','res://\uE000':'','res://\u{10000}':''})
  const dir=DirAccess.open('res://',fs)
  assert.deepEqual(dir.get_files(),['Z','a','\uE000','\u{10000}'])
  assert.deepEqual(dir.get_directories(),['Zoo','stage10','stage2'])
  assert.equal(dir.get_include_hidden(),false)
  assert.equal(dir.get_include_navigational(),false)
  dir.include_hidden=true
  dir.set_include_navigational(true)
  assert.deepEqual(dir.get_directories(),['.','..','.tools','Zoo','stage10','stage2'])
  assert.deepEqual(dir.get_files(),['.cache','Z','a','\uE000','\u{10000}'])
  assert.deepEqual(DirAccess.get_directories_at('res://',fs),['Zoo','stage10','stage2'])
  assert.deepEqual(DirAccess.get_files_at('res://',fs),['Z','a','\uE000','\u{10000}'])
  dir.list_dir_begin()
  assert.equal(dir.get_next(),'.')
  assert.equal(dir.current_is_dir(),true)
  dir.include_navigational=false
  assert.equal(dir.get_next(),'.tools')
  dir.set_include_hidden(false)
  const rows=[]
  for(let name=dir.get_next();name;name=dir.get_next())rows.push([name,dir.current_is_dir()])
  assert.deepEqual(rows,[['Zoo',true],['stage10',true],['stage2',true],['Z',false],['a',false],
    ['\uE000',false],['\u{10000}',false]])
  dir.list_dir_begin()
  dir.get_files()
  assert.equal(dir.get_next(),'')
})

test('identity comparisons simplify only within the virtual root and require existing aliases',()=>{
  const fs=new UserFiles(undefined,'a',{'res://vault/slot':'linked'})
  fs.makeDirectory('user://vault',true)
  fs.open('user://vault/slot',2).close()
  const d=DirAccess.open('user://vault',fs)
  assert.ok(d.is_case_sensitive('.')&&d.is_case_sensitive('res://'))
  assert.ok(d.is_equivalent('','.')&&d.is_equivalent('..','user://'))
  assert.ok(d.is_equivalent('slot','user://vault/other/../slot'))
  assert.ok(d.is_equivalent('missing','missing'))
  assert.equal(d.is_equivalent('missing','./missing'),false)
  assert.equal(d.is_equivalent('slot','Slot'),false)
  assert.equal(d.is_equivalent('slot','res://vault/slot'),false)
  for(const path of ['../../vault/slot','C:/vault/slot','/vault/slot','file:///vault/slot','user://../vault/slot']){
    assert.equal(d.is_equivalent(path,path),false)
    assert.equal(d.is_case_sensitive(path),false)
  }
  assert.throws(()=>fs.open('user://vault/other/../slot',2),TypeError)
  assert.throws(()=>fs.open('user://.hidden',2),TypeError)
  assert.throws(()=>fs.checkedSavePath('res://vault/slot'),TypeError)
})

test('non-kept temporary files release after the last alias and cannot overwrite a saved file',()=>{
  const storage=memory(),fs=new UserFiles(storage,'game')
  fs.open('user://probe-1.dat',2).close()
  const scope=new TemporaryScope()
  const file=scope.set(1,FileAccess.create_temp(7,'probe','.dat',false,fs))
  const path=file.get_path()
  assert.match(path,/^user:\/\/probe-\d+\.dat$/)
  assert.notEqual(path,'user://probe-1.dat')
  assert.equal(fs.file_exists(path),true)
  assert.equal(new UserFiles(storage,'game').file_exists(path),false)
  file.store_string('hello')
  file.flush()
  assert.equal(fs.get_file_as_string(path),'hello')
  scope.set(2,file)
  file.close()
  file.close()
  scope.set(1,null)
  assert.equal(fs.file_exists(path),true)
  scope.set(2,null)
  assert.equal(fs.file_exists(path),false)
  scope.close()
  assert.equal(storage.values.size,1)
  assert.ok(fs.file_exists('user://probe-1.dat'))
})

test('temporary directory owner cleans nested data even with a changed current path and pending writer',()=>{
  const storage=memory(),fs=new UserFiles(storage,'game')
  const dir=DirAccess.create_temp('scratch',false,fs),root=dir.get_current_dir()
  dir.make_dir_recursive('workspace/a')
  dir.change_dir('workspace/a')
  const path=dir.get_current_dir()+'/save'
  const f=fs.open(path,2)
  f.store_string('first')
  f.flush()
  assert.deepEqual(dir.get_files(),['save'])
  f.store_string('late')
  assert.equal(storage.values.size,0)
  dir[dispose]()
  dir[dispose]()
  f.close()
  assert.equal(DirAccess.dir_exists_absolute(root,fs),false)
  assert.equal(fs.file_exists(path),false)
  assert.equal(storage.values.size,0)
})

test('kept temporary data is persistent only in its own project and limits apply before reservation',()=>{
  for(const legacy of [false,true]){
    const storage=memory(),use=name=>new UserFiles(storage,name,{},[],legacy)
    const fs=use('one')
    for(const bad of ['../../a','user://abc','D:/temp','nested/name','.hidden','z'.repeat(97)]){
      assert.equal(DirAccess.create_temp(bad,false,fs),null)
      assert.equal(DirAccess.get_open_error(fs),10)
      assert.equal(FileAccess.create_temp(2,bad,'txt',false,fs),null)
      assert.equal(fs.get_open_error(),10)
    }
    assert.equal(FileAccess.create_temp(2,'ok','../other',false,fs),null)
    assert.equal(FileAccess.create_temp(0,'ok','',true,fs),null)
    assert.equal(storage.values.size,0)
    const scope=new TemporaryScope()
    const f=scope.set(1,FileAccess.create_temp(3,'cache','data.bin',true,fs))
    assert.equal(fs.get_open_error(),0)
    const path=f.get_path_absolute()
    f.store_string('kept')
    const root=scope.set(2,DirAccess.create_temp('cache',true,fs)).get_current_dir()
    scope.close()
    assert.equal(f.is_open(),false)
    assert.ok(use('one').isDirectory(root))
    assert.equal(use('one').get_file_as_string(path),'kept')
    assert.equal(use('two').file_exists(path),false)
    assert.equal(use('two').isDirectory(root),false)
  }
})
