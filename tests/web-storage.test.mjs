import assert from 'node:assert/strict'
import test from 'node:test'
import {UserFiles,DirAccess,FileAccess,ConfigFile,Time,str_to_var,var_to_str,Color,Vector3} from '@gdmini/engine2d'
import {saveStorage} from '../hosts/storage.mjs'

test('save directories are per project, reject traversal, and cannot write into linked bytes',()=>{
  const entries=new Map()
  const sdk={getStorageSync:k=>entries.get(k),setStorageSync:(k,v)=>entries.set(k,v),
    removeStorageSync:k=>entries.delete(k),getStorageInfoSync:()=>({keys:[...entries.keys()]})}
  const fs=new UserFiles(saveStorage(sdk),'a',{'res://raw.bin':{base64:'AP8A',bytes:3}})
  const other=new UserFiles(saveStorage(sdk),'b')
  for(const path of ['user://foo/../bar','user://foo/.','user://.settings','user://abc//d','user://a\0b','user:///x'])
    assert.throws(()=>fs.open(path,2),TypeError)
  assert.equal(DirAccess.make_dir_recursive_absolute('user://slots/one',fs),0)
  assert.equal(DirAccess.make_dir_recursive_absolute('res://slots',fs),10)
  assert.equal(DirAccess.copy_absolute('res://raw.bin','user://slots/one/bytes',-1,fs),0)
  const view=DirAccess.open('user://slots',fs)
  assert.equal(view.list_dir_begin(),0)
  assert.equal(view.get_next(),'one')
  assert.ok(view.current_is_dir())
  assert.equal(view.get_next(),'')
  assert.ok(view.remove('one')!==0)
  assert.equal(view.change_dir('one'),0)
  assert.deepEqual(view.get_files(),['bytes'])
  assert.deepEqual(fs.get_file_as_bytes('user://slots/one/bytes'),[0,255,0])
  assert.equal(view.copy('bytes','res://raw.bin'),10)
  assert.deepEqual(fs.get_file_as_bytes('res://raw.bin'),[0,255,0])
  assert.deepEqual(other.list('user://',true),[])
  assert.equal(view.remove('bytes'),0)
  assert.equal(view.change_dir('..'),0)
  assert.equal(view.remove('one'),0)
  assert.equal(view.change_dir('one'),19)
  assert.equal(DirAccess.open('user://missing',fs),null)
  assert.equal(DirAccess.get_open_error(fs),19)
})
test('file cursors include the original BOM, holes are zero-filled and closed handles cannot commit twice',()=>{
  const f=FileAccess.open('res://settings.txt',1,{'res://settings.txt':{text:'🌐',bytes:7}})
  assert.equal(f.get_as_text(),'🌐')
  assert.equal(f.get_position(),0)
  assert.deepEqual(f.get_buffer(3),[239,187,191])
  assert.equal(f.get_position(),3)
  assert.equal(f.get_line(),'🌐')
  const fs=new UserFiles()
  assert.equal(fs.open('user://save',3),null)
  assert.equal(fs.get_open_error(),7)
  const g=fs.open('user://save',7)
  g.seek(3);g.store_8(255);g.flush()
  assert.deepEqual(fs.get_file_as_bytes('user://save'),[0,0,0,255])
  assert.equal(g.resize(2),0)
  assert.equal(g.resize(5),0)
  g.close();g.close()
  assert.deepEqual(fs.get_file_as_bytes('user://save'),[0,0,0,0,0])
  assert.equal(g.store_buffer([91]),false)
})
test('legacy spatial mini-game text and new empty files remain distinguishable',()=>{
  const entries=new Map([['gdmini/old/save','1:ordinary text']])
  const sdk={getStorageSync:k=>entries.get(k)??'',setStorageSync:(k,v)=>entries.set(k,v)}
  const load=()=>new UserFiles(saveStorage(sdk,true),'old',{},[],true)
  assert.equal(load().get_file_as_string('user://save'),'1:ordinary text')
  load().open('user://empty',2).close()
  assert.equal(load().file_exists('user://empty'),true)
  assert.equal(load().file_exists('user://absent'),false)
})
test('ConfigFile reads only data variants and preserves merge and erase semantics',()=>{
  const cfg=new ConfigFile()
  assert.equal(cfg.parse('; defaults\nfoo="😃"\n[prefs]\n"a b"=Color(1,0,0,1)\nvec=Vector3(2,0,1)\n'),0)
  assert.equal(cfg.parse('[prefs]\ncheck=true ; a comment\n'),0)
  assert.deepEqual(cfg.get_sections(),['','prefs'])
  assert.ok(cfg.get_value('prefs','a b') instanceof Color)
  assert.ok(cfg.get_value('prefs','vec') instanceof Vector3)
  assert.equal(cfg.get_value('prefs','check'),true)
  cfg.erase_section_key('','foo')
  assert.deepEqual(cfg.get_sections(),['prefs'])
  assert.equal(cfg.save('res://untouchable.cfg'),10)
  assert.equal(cfg.parse('x=Object(Foo, "a": 42)'),43)
  assert.equal(cfg.parse('x=Resource("res://asset.tres")'),43)
  assert.equal(cfg.has_section_key('','x'),false)
  for(const bad of ['[', '["x"','{1:}', 'null garbage', 'x()', 'Callable()', '['.repeat(5000)])
    assert.equal(str_to_var(bad),null)
  const data=str_to_var('{"__proto__": [1, 2], "x": PackedByteArray(0, 255)}')
  assert.deepEqual(data.get('__proto__'),[1,2])
  assert.deepEqual(data.get('x'),[0,255])
  assert.deepEqual(str_to_var(var_to_str(data)),data)
  const cycle=[];cycle.push(cycle)
  assert.throws(()=>var_to_str(cycle),SyntaxError)
})
test('Time conversions use UTC epoch days including negative seconds, year zero and century rules',()=>{
  let tick=20
  const time=new Time(()=>tick,()=>Date.UTC(2024,1,29,23,59,59,250))
  tick=20.5
  assert.equal(time.get_ticks_usec(),500)
  assert.equal(time.get_ticks_msec(),0)
  tick=30
  assert.equal(time.get_ticks_msec(),10)
  tick=-5
  assert.equal(time.get_ticks_usec(),10000)
  assert.equal(time.get_datetime_string_from_system(true),'2024-02-29T23:59:59')
  assert.equal(time.get_datetime_dict_from_system(true).get('dst'),false)
  assert.equal(time.get_unix_time_from_system(),1709251199.25)
  assert.equal(time.get_datetime_string_from_unix_time(-1),'1969-12-31T23:59:59')
  assert.equal(time.get_unix_time_from_datetime_string('1900-02-29'),0)
  assert.equal(time.get_unix_time_from_datetime_string('11:23:05'),40985)
  assert.equal(time.get_offset_string_from_offset_minutes(-45),'-00:45')
  assert.equal(time.get_offset_string_from_offset_minutes(330),'+05:30')
  assert.equal(time.get_datetime_string_from_datetime_dict(new Map([['month',3]])),'1970-03-01T00:00:00')
  for(const s of ['0000-02-29','0001-01-01','1500-02-28','1600-02-29','1969-02-11','2000-02-29','2100-03-01']){
    const unix=time.get_unix_time_from_datetime_string(s)
    assert.equal(time.get_date_string_from_unix_time(unix),s)
    assert.equal(time.get_unix_time_from_datetime_dict(time.get_datetime_dict_from_unix_time(unix)),unix)
  }
  for(let t=-90000000000;t<90000000000;t+=170296001){
    const date=new Date(t*1000)
    assert.equal(time.get_datetime_string_from_unix_time(t),date.toISOString().replace(/^-000/,'-').slice(0,19))
    assert.equal(time.get_date_dict_from_unix_time(t).get('weekday'),date.getUTCDay())
  }
})

test('a failed save stays readable and the next explicit write survives restart',t=>{
  const warn=t.mock.method(console,'warn',()=>{})
  for(const spatial of [true,false]){
    const data=new Map(),path='user://progress.json'
    let attempts=0
    const sdk={getStorageSync:k=>data.get(k)??'',getStorageInfoSync:()=>({keys:[...data.keys()]}),
      setStorageSync(k,v){
        if(++attempts===1)throw Error('temporary quota')
        data.set(k,v)
      }}
    const launch=()=>new UserFiles(saveStorage(sdk,spatial),'game',{},[],spatial)
    const fs=launch()
    function save(value){
      const f=fs.open(path,2)
      f.store_string(value)
      f.close()
      return f.get_error()
    }
    assert.equal(save('level 1'),13)
    assert.equal(fs.get_file_as_string(path),'level 1')
    assert.deepEqual(fs.list('user://',false),['progress.json'])
    assert.equal(launch().file_exists(path),false)
    assert.equal(save('level 2'),0)
    assert.equal(attempts,2)
    assert.equal(launch().get_file_as_string(path),'level 2')
  }
  assert.equal(warn.mock.callCount(),2)
})

test('read protection, quota errors and failed removals keep their session view',t=>{
  const warn=t.mock.method(console,'warn',()=>{})
  let blocked=true,writes=0
  const sdk={getStorageSync:()=>{if(blocked)throw Error('denied');return '1:old'},
    getStorageInfoSync:()=>({keys:['a','b']}),setStorageSync(){writes++;throw Error('quota')}}
  const denied=saveStorage(sdk)
  assert.equal(denied.getItem('a'),null)
  blocked=false
  denied.setItem('a','scratch')
  assert.equal(denied.getItem('a'),'scratch')
  assert.equal(writes,0)
  const storage=saveStorage(sdk)
  storage.setItem('a','first')
  storage.setItem('a','last')
  assert.equal(storage.getItem('a'),'last')
  assert.equal(storage.getItem('b'),'old')
  storage.removeItem('a')
  assert.equal(storage.getItem('a'),null)
  assert.deepEqual(storage.keys(),['b'])
  assert.equal(writes,3)
  assert.equal(warn.mock.callCount(),2)
})
