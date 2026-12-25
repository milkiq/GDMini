"""Separate plugin import overrides from the runtime and both project readers."""
import json,sys
from pathlib import Path
from unittest.mock import patch

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source,cli
from source import Unsupported,read,save,stage

KEY='sample_tool/scanner/mode'
FLAG='sample_tool/check_online'
CONFIG={'version':1,'settings':{KEY:-2,FLAG:False}}
PLUGIN='res://addons/sample_tool/plugin.cfg'

def fixture(path,extra='',enabled=None):
    path.mkdir()
    active=enabled if enabled is not None else [PLUGIN]
    for file in set(active)|{'res://addons/inactive/plugin.cfg'}:
        p=path/file[6:]
        p.parent.mkdir(exist_ok=True,parents=True)
        p.write_text('[plugin]\nname="Scanner"\ndescription="offline fixture"\nauthor="test"\nversion="1"\nscript="main.gd"\n','utf8')
        (p.parent/'main.gd').write_text("""@tool
extends EditorPlugin
func _enter_tree():
    var observation = [
        ProjectSettings.get_setting("sample_tool/scanner/mode", 71),
        ProjectSettings.get_setting("sample_tool/check_online", true),
        ProjectSettings.get_setting("sample_tool/untouched", 72)
    ]
    FileAccess.open("res://.godot/import-observed.json",FileAccess.WRITE).store_string(JSON.stringify(observation))
""",'utf8')
    (path/'project.godot').write_text('config_version=5\n[application]\nrun/main_scene="res://entry.tscn"\n'
        '[editor_plugins]\nenabled=PackedStringArray('+','.join(json.dumps(p) for p in active)+')\n'
        '[sample_tool]\nuntouched=8\n[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=360\n'
        '[rendering]\nrenderer/rendering_method="gl_compatibility"\n'+extra,'utf-8-sig',newline='\r\n')
    (path/'entry.tscn').write_text('[gd_scene format=3]\n[node name="Entry" type="Node2D"]\n','utf8')
    return path

def run(dest):
    dest.mkdir(parents=True,exist_ok=False)
    original=fixture(dest/'original')
    source_bytes=(original/'project.godot').read_bytes()
    src=dest/'trusted'
    stage(original,src,True)
    config=src/'project.godot'
    baseline=config.read_bytes()
    observed=[];rejected={}

    def blocked(label,action):
        with patch.object(source,'invoke',side_effect=AssertionError('invalid input started Godot')):
            try:action()
            except Unsupported as ex:
                assert ex.issue['code']=='IMPORT_SETTINGS',(label,ex.issue)
                rejected[label]=ex.issue['feature']
            else:raise AssertionError(label+' accepted')

    def attempt(label,spec,root=src):
        blocked(label,lambda:source.import_assets(root,dest/'profile',spec))
        assert config.read_bytes()==baseline

    blocked('untrusted extract',lambda:source.extract(original,import_settings=CONFIG))
    attempt('original project',CONFIG,original)
    plain=dest/'untrusted'
    stage(original,plain)
    attempt('untrusted stage',CONFIG,plain)
    for key in ['application/run/main_scene','inactive/setting','sample_tool','sample_tool/','sample_tool//mode',
                'sample_tool/../mode','sample_tool/updater.mode','sample_tool/ok\n[autoload]','sample_tool/x=2',
                'sample_tool/option;comment','sample_tool/option.windows','sample_tool\\mode','other/sample_tool/key',
                'sample_tool/untouched']:
        attempt('key '+key,dict(CONFIG,settings={key:1}))
    for i,value in enumerate([1.0,'text',None,[],{},2**63,-2**63-1]):
        attempt('value '+str(i),dict(CONFIG,settings={KEY:value}))
    for i,spec in enumerate([{},[],dict(CONFIG,other=True),dict(CONFIG,version=True),dict(CONFIG,version=2),
                              dict(CONFIG,settings={}),dict(CONFIG,settings=[])]):
        attempt('schema '+str(i),spec)
    for i,text in enumerate(['{"version":1,"settings":{"a/b":0,"a/b":1}}',
                             '{"version":1,"version":1,"settings":{"sample_tool/scanner/mode":1}}',
                             '{"version":1,"settings":{"sample_tool/flag":true,"sample_tool/\\u0066lag":false}}',
                             '{"version":1,"settings":']):
        file=dest/('bad-'+str(i)+'.json')
        file.write_text(text,'utf8')
        attempt('json '+str(i),file)
    attempt('absent file',dest/'absent.json')

    def conflicting(label,extra='',enabled=None,sidecar=None,spec=CONFIG):
        wd=dest/('conflict-'+label)
        wd.mkdir()
        project=fixture(wd/'fixture',extra,enabled)
        if sidecar:(project/sidecar).write_text('[sample_tool]\nscanner/mode=1\n','utf8')
        target=wd/'copy'
        stage(project,target,True)
        before=(target/'project.godot').read_bytes()
        attempt(label,spec,target)
        assert before==(target/'project.godot').read_bytes()
    conflicting('duplicate-key','[sample_tool]\nscanner/mode=-2\n')
    conflicting('quoted-key','[sample_tool]\n"scanner/mode"=0\n')
    conflicting('subsection','[sample_tool/scanner]\nmode = 1\n')
    conflicting('feature-key','[sample_tool]\nscanner/mode.editor=0\n')
    conflicting('reserved',enabled=['res://addons/rendering/plugin.cfg'],spec=dict(CONFIG,settings={'rendering/unsafe':False}))
    conflicting('disabled',enabled=[])
    conflicting('wrong-directory',enabled=['res://addons/sample_tool/nested/plugin.cfg'])
    conflicting('override',sidecar='override.cfg')
    conflicting('binary',sidecar='project.binary')

    def fake(exe,project,profile,args,**kwargs):
        assert exe==source.STOCK and '--editor' in args and '--import' in args
        if project!=src:
            assert 'sample_tool' not in source.settings(project)
            observed.append('empty')
            return 'warmup'
        values=source.settings(src)
        assert values['sample_tool']=={'untouched':'8'} and values[''][KEY]=='-2' and values[''][FLAG]=='false',values
        assert 'theme/custom_font' not in values.get('gui',{})
        assert 'mouse_cursor/custom_image' not in values.get('display',{})
        assert config.read_bytes()!=baseline and (original/'project.godot').read_bytes()==source_bytes
        config.write_bytes(b'editor changes\n')
        observed.append('project')
        if failing:raise Unsupported('FRONTEND','stock','synthetic plugin error')
        return 'ok'

    for failing in (False,True):
        with patch.object(source,'invoke',fake):
            try:
                assert source.import_assets(src,dest/'profile',CONFIG)=='ok'
                assert not failing
            except Unsupported as error:
                assert failing and error.issue['code']=='FRONTEND',error
        assert config.read_bytes()==baseline and (original/'project.godot').read_bytes()==source_bytes
    assert observed==['empty','project','empty','project'],observed
    save(dest/'settings.json',CONFIG)
    # A tiny, offline stock plugin proves the settings are visible only during
    # import. Both readers must receive the byte-for-byte restored staging file.
    calls=[]
    invoke=source.invoke
    def watch(exe,project,profile,args,*extra,**kwargs):
        if '--script' in args:
            assert (project/'project.godot').read_bytes()==baseline
            calls.append('stock' if exe==source.STOCK else 'recorder')
        result=invoke(exe,project,profile,args,*extra,**kwargs)
        if '--import' in args and (project/'addons').is_dir():
            assert read(project/'.godot/import-observed.json')==[-2,False,8]
            calls.append('import')
        return result
    with patch.object(source,'invoke',watch):
        info=cli.project_build(original,dest/'stock','module',only_check=True,trusted_plugins=True,
                               import_settings=dest/'settings.json')
    assert info['status']=='checked' and info['import_settings']==CONFIG,info
    assert read(dest/'stock/report/import-settings.json')==CONFIG
    assert calls[0]=='import' and calls[1:]==['stock','recorder']*((len(calls)-1)//2) and len(calls)>=3,calls
    assert (original/'project.godot').read_bytes()==source_bytes and not (original/'.godot').exists()
    default=original/'gdmini.import.json'
    save(default,CONFIG)
    def capture(project,**kwargs):
        assert kwargs['trusted_plugins'] and kwargs['import_settings']==CONFIG,kwargs
        return None,[],[{'code':'OBSERVED'}]
    with patch.object(cli,'extract',capture):
        info=cli.project_build(original,dest/'default','module',trusted_plugins=True)
        assert info['issues']==[{'code':'OBSERVED'}],info
        default.write_text('{','utf8')
        info=cli.project_build(original,dest/'explicit','module',trusted_plugins=True,import_settings=dest/'settings.json')
        assert info['issues']==[{'code':'OBSERVED'}],info
    info=cli.project_build(original,dest/'bad-default','module',trusted_plugins=True)
    assert info['status']=='blocked' and info['issues'][0]['code']=='IMPORT_SETTINGS'
    save(dest/'summary.json',dict(status='pass',reference=source.PIN['editor_version'],calls=calls,
        events=len(calls)+len(observed),restored=['success','failure'],rejected=rejected))
    print('PASS import settings',len(rejected),'rejections, no retry, exact restoration, readers',calls)

if __name__=='__main__':
    if not __debug__:raise SystemExit('Assertions required')
    run(Path(sys.argv[1]).resolve())
