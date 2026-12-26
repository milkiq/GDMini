"""Portable linker checks. Pass --godot for stock 4.8, Recorder and minified module replay."""
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from p5_shared import HOME,Path,sys,extract,link,build_payload,oracle,replay,read,save
from source import Unsupported
from link import collect_data_files
from native_calls import static_call
from p6_script_resources import resource_scope,scoped_operand

SCOPE={'version':1,'dataFiles':['res://name.txt','res://bom.txt','res://empty.txt']}
MISSING='''
func missing():
    return [FileAccess.get_file_as_string("res://missing.txt"), FileAccess.open("res://missing.txt", FileAccess.READ) == null]
'''
SCRIPT='''extends Node
func literal():
    var path := "res://one.txt"
    var flags := FileAccess.READ
    var f := FileAccess.open(path, flags)
    return [f.get_length(), f.get_as_text(), FileAccess.get_file_as_string("res://one.txt")]

func read(path: String):
    var f = FileAccess.open(path, FileAccess.READ)
    return [f.get_length(), f.get_as_text(), FileAccess.get_file_as_string(path)]

func probe(path: String):
    return [FileAccess.file_exists(path), FileAccess.file_exists("res://unused.txt"), FileAccess.file_exists("res://missing.txt")]

func closed():
    var f = FileAccess.open("res://one.txt", FileAccess.READ)
    f.close()
    f.close()
    return [f.get_length(), f.get_as_text()]

func unrelated():
    return ["res://docs/word.md", "res://raw.dat", "res://unused.txt"]
'''+MISSING

def project_files(project):
    for key,text in [('one.txt','中文\r\n'),('name.txt','OK'),('empty.txt',''),
                     ('bom.txt','\ufeff中文😀\r\na\rb\n\r\r\n'),('unused.txt','unused-content'),
                     ('docs/.gdignore',''),('docs/word.md','ignored-by-godot-doc'),
                     ('export_credentials.cfg','excluded-credentials'),('.hidden.txt','hidden-content')]:
        file=project/key
        file.parent.mkdir(parents=True,exist_ok=True)
        file.write_bytes(text.encode('utf8'))
    (project/'raw.dat').write_bytes(b'\xff\x80')
    (project/'binary.dat').write_bytes(b'abc\0def')

def rejected(code,fn,*args):
    try:fn(*args)
    except Unsupported as error:
        assert error.issue['code']==code,error
    else:raise AssertionError('expected '+code)

def portable(project):
    # Supply ClassDB argument counts without requiring a local editor in CI.
    reg=SimpleNamespace(resource_scope=None,uses={},use=lambda *_:None,member=lambda *_:None,
        static_methods={('FileAccess',name):dict(hash=1,arguments=[{}]*count)
                        for name,count in [('open',2),('get_file_as_string',1),('file_exists',1)]})
    def call(name,*args):
        event={'op':'write_call_native_static','class':'FileAccess','method':name}
        return static_call(reg,event,list(args),'res://entry.gd:3','res://entry.gd','read')
    def literal(key):return dict(kind='literal',type='String',value=key)
    def collect(*items):
        body=[dict(op='store',line=3,expr=item) for item in items]
        scripts={'res://entry.gd':dict(functions=[dict(body=body)])}
        return collect_data_files(project,scripts,reg.resource_scope,[])
    for flags in [2,3,7,0]:
        rejected('FILE_MODE',call,'open',literal('res://one.txt'),dict(kind='literal',type='int',value=flags))
    rejected('FILE_MODE',call,'open',literal('res://one.txt'),dict(kind='arg',type='int',id=1))
    arg=dict(kind='arg',type='String',id=0)
    rejected('FILE_SCOPE',call,'get_file_as_string',arg)
    assert collect(call('get_file_as_string',literal('res://missing.txt')))=={}
    for path in ['docs/word.md','export_credentials.cfg','.hidden.txt']:
        rejected('FILE_SCOPE',collect,call('get_file_as_string',literal('res://'+path)))
    for key in ['res://raw.dat','res://binary.dat']:
        rejected('FILE_ENCODING',collect,call('get_file_as_string',literal(key)))
    for key in ['res://../one.txt','user://one.txt','res://nested//one.txt']:
        rejected('RESOURCE_PATH',resource_scope,dict(SCOPE,dataFiles=[key]))
    for key in ['res://*.txt','res://entry.gd','uid://abc','res://C:/one.txt']:
        rejected('FILE_PATH',resource_scope,dict(SCOPE,dataFiles=[key]))
    rejected('RESOURCE_SCOPE',resource_scope,dict(SCOPE,dataFiles=['res://one.txt']*2))
    reg.resource_scope=resource_scope(dict(SCOPE,dataFiles=['res://missing.txt']))
    rejected('FILE_MISSING',collect,call('get_file_as_string',arg))
    reg.resource_scope=resource_scope(dict(SCOPE,dataFiles=['res://docs/word.md']))
    rejected('FILE_SCOPE',collect,call('get_file_as_string',arg))
    reg.resource_scope=resource_scope(SCOPE)
    rejected('RESOURCE_LITERAL',scoped_operand,reg,arg,'res://entry.gd:3')
    files=collect(call('get_file_as_string',literal('res://one.txt')),call('get_file_as_string',arg),
                  call('file_exists',literal('res://unused.txt')),literal('res://raw.dat'))
    assert set(files)==set(SCOPE['dataFiles'])|{'res://one.txt'},files
    assert files['res://one.txt']==dict(text='中文\r\n',bytes=8)
    assert files['res://bom.txt']==dict(text='中文😀\r\na\rb\n\r\r\n',bytes=22,declared=True)

def integration(project,work):
    (project/'project.godot').write_text('config_version=5\n[application]\nrun/main_scene="res://entry.tscn"\n','utf8')
    (project/'entry.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://entry.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
''','utf8')
    script=project/'entry.gd'
    script.write_text(SCRIPT,'utf8')
    save(project/'gdmini.resources.json',SCOPE)
    raw,events,issues=extract(project,resource_scope=read(project/'gdmini.resources.json'))
    assert not issues,issues
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    assert {w['code'] for w in ir['warnings']}=={'FILE_MISSING'}
    build_payload(work,'module',ir,files)
    module=work/'payload/game.mjs'
    contents=module.read_bytes()
    assert all(marker not in contents for marker in (b'unused-content',b'ignored-by-godot-doc',b'excluded-credentials'))
    assert set(read(work/'report/linked.json')['data_files'])==set(SCOPE['dataFiles'])|{'res://one.txt'}
    expected=oracle(project,'''extends SceneTree
func _initialize():
    var n = load("res://entry.tscn").instantiate()
    var rows = [n.literal(), n.read("res://name.txt"), n.read("res://bom.txt"), n.read("res://empty.txt"), n.probe("res://name.txt"), n.missing()]
    FileAccess.open("res://.godot/probe.json", FileAccess.WRITE).store_string(JSON.stringify(rows))
    n.free()
    quit()
''')
    boot='const n=pkg.entryNode(pkg.createGame().tree.root)\n'
    actual=replay(module,boot+'''
if(JSON.stringify(n.closed())!=='[0,""]')throw Error("closed handle")
if(n.unrelated()[0]!=="res://docs/word.md")throw Error("missing unrelated literal")
for(const key of ["res://unused.txt","res://one.txt","res://docs/word.md","res://../outside.txt","__proto__"]){
  try{n.read(key);throw Error("unexpected read "+key)}
  catch(error){if(!(error instanceof TypeError)||!error.message.includes("declared dataFiles"))throw error}
}
console.log(JSON.stringify([n.literal(),n.read("res://name.txt"),n.read("res://bom.txt"),n.read("res://empty.txt"),n.probe("res://name.txt"),n.missing()]))
''')
    assert actual==expected,(actual,expected)
    del raw['resourceScope']
    assert any(i['code']=='FILE_SCOPE' for i in link(project,raw,events)[2])
    (project/'gdmini.resources.json').unlink()
    script.write_text('extends Node\n'+MISSING,'utf8')
    raw,events,issues=extract(project)
    assert not issues,issues
    ir,files,issues=link(project,raw,events)
    assert not issues and ir['data_files']=={},issues
    empty=work/'missing'
    empty.mkdir()
    build_payload(empty,'module',ir,files)
    assert replay(empty/'payload/game.mjs',boot+'console.log(JSON.stringify(n.missing()))')==['',True]
    script.write_text('''extends Node
func write():
    return FileAccess.open("res://one.txt", FileAccess.WRITE)
func mode_arg(mode: FileAccess.ModeFlags):
    return FileAccess.open("res://one.txt", mode)
func conditional(change: bool):
    var mode := FileAccess.READ
    if change:
        mode = FileAccess.READ_WRITE
    return FileAccess.open("res://one.txt", mode)
func raw_text():
    return FileAccess.get_file_as_string("res://raw.dat")
''','utf8')
    raw,events,issues=extract(project)
    assert not issues,issues
    problems=link(project,raw,events)[2]
    assert [(i['code'],i['where']) for i in problems]==[
        ('FILE_MODE','res://entry.gd:3'),('FILE_MODE','res://entry.gd:5'),
        ('FILE_MODE','res://entry.gd:10'),('FILE_ENCODING','res://entry.gd:12')],problems
    print('PASS',len(expected),'stock 4.8 comparisons, minified modules, missing-only table, scope and mode guards')

if __name__=='__main__':
    (HOME/'.work').mkdir(exist_ok=True)
    with TemporaryDirectory(dir=HOME/'.work') as d:
        work=Path(d)
        project=work/'project'
        project_files(project)
        portable(project)
        if '--godot' in sys.argv:integration(project,work)
