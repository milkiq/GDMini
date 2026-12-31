"""Front end. Use only trusted Godot projects. Temporary copy isolates writes, not execution."""
from pathlib import Path
import hashlib, json, os, re, shutil, subprocess, tempfile, collections
if __package__:
    from . import toolchain
else:
    import toolchain
HOME=Path(__file__).resolve().parents[1]
HERE=HOME/'build'
PIN=toolchain.load_pin()
# Public ClassDB additions in the Web Recorder relative to the retained
# spatial Recorder. Keep diagnostics and the inventory test in agreement.
WEB_RECORDER_ONLY=(
    'CSGBox3D','CSGCombiner3D','CSGCylinder3D','CSGMesh3D','CSGPolygon3D','CSGPrimitive3D',
    'CSGShape3D','CSGSphere3D','CSGTorus3D','GridMap','JSONRPC','NavigationMeshGenerator',
    'MultiplayerSpawner','MultiplayerSynchronizer','OfflineMultiplayerPeer','SceneMultiplayer',
    'SceneReplicationConfig','WebRTCDataChannel','WebRTCDataChannelExtension','WebRTCMultiplayerPeer',
    'WebRTCPeerConnection','WebRTCPeerConnectionExtension','WebSocketMultiplayerPeer',
    'WebSocketPeer','ZIPPacker','ZIPReader',
)
_TEMP_ROOT=None

def set_temp_root(path):
    global _TEMP_ROOT
    _TEMP_ROOT=Path(path).resolve() if path else None

def configure_tools(godot_exe=None,recorder=None):
    global CACHE,STOCK,RECORDER,TRACE,API
    CACHE=toolchain.tools_root()
    STOCK=toolchain.editor_path(PIN,CACHE,godot_exe)
    RECORDER=toolchain.recorder_dir(PIN,CACHE,recorder)
    TRACE=RECORDER/PIN['recorder_console']
    API=toolchain.api_path(CACHE)

configure_tools()

def _pick_temp_parent(project=None):
    proj_resolved=Path(project).resolve() if project is not None else None
    candidates=[]
    env_tmp=os.environ.get('GDMINI_TEMP','').strip()
    if env_tmp:candidates.append(Path(env_tmp).resolve())
    if _TEMP_ROOT is not None:candidates.append(_TEMP_ROOT)
    if CACHE.is_dir():candidates.append(CACHE.resolve())
    if proj_resolved is not None:candidates.append(proj_resolved.parent)
    for cand in candidates:
        if not cand.is_dir():continue
        if proj_resolved is not None and cand.is_relative_to(proj_resolved):continue
        return cand
    return None

def temp_dir(prefix='gdmini-',project=None):
    return tempfile.TemporaryDirectory(prefix=prefix,dir=_pick_temp_parent(project))

def sha(data):return hashlib.sha256(data).hexdigest()
def read(p):return json.loads(p.read_text('utf-8-sig'))
def save(p,d):
    p.parent.mkdir(parents=True,exist_ok=True)
    p.write_text(json.dumps(d,ensure_ascii=False,indent=2,allow_nan=False)+'\n','utf8',newline='\n')
class Unsupported(Exception):
    def __init__(self,code,where,feature,detail=''):
        self.issue=dict(code=code,where=where,feature=feature,detail=detail)
        super().__init__(f'{code} {where} {feature} {detail}'.strip())
def check(ok,code,where,feature,detail=''):
    if not ok:raise Unsupported(code,where,feature,detail)
def toolcheck(*,require_current=False):
    try:
        toolchain.verify_recorder(PIN,RECORDER,require_current=require_current)
        toolchain.verify_file(API,PIN['api_sha256'],'API_VERSION')
        toolchain.verify_editor(PIN,STOCK)
    except toolchain.ToolError as error:
        raise Unsupported(error.code,str(error.path),PIN['release'],error.reason) from error
SAMPLER_DIAGNOSTIC='ERROR: Condition "!actions.custom_samplers.has(function->arguments[j].tex_builtin)" is true. Continuing.'
FOCUS_ACTIONS=frozenset(('ui_accept','ui_left','ui_right','ui_up','ui_down','ui_focus_prev','ui_focus_next'))
IMPORT_PLUGIN_CALLBACKS=frozenset((
    '_import','_import_file','_get_import_options','_get_option_visibility',
    '_get_recognized_extensions','_get_save_extension','_get_resource_type',
    '_get_preset_count','_get_preset_name',
))
_AT_FRAME=re.compile(r'^\s+at:\s+([^\n(]+?)\s+\((res://[^)\n]+):\d+\)\s*$')
_BT_FRAME=re.compile(r'^\s+\[\d+\]\s+([^\n(]+?)\s+\((res://[^)\n]+):\d+\)\s*$')

def uses_focus(scene,compiled):
    # GUI focus navigation consumes actions internally. Infer the dependency
    # from the same member manifest as linking, never from game source text.
    focus=read(HOME/'features/p6/gui_focus.json')
    names={k.split('.',1)[1] for k in focus['members']}
    # Some controls consume default actions even when the project never
    # references focus properties or ui_* action names in a script.
    automatic={kind for feature in ('ui_slider','ui_check','ui_line_edit','ui_text_edit','ui_scroll','ui_tabs',
                                    'ui_option','ui_item_list','ui_menu','ui_popup_menu','ui_tree',
                                    'ui_color_picker','ui_color_picker_button','ui_link_button','ui_spin_box',
                                    'ui_split','ui_foldable','ui_dialog')
               for kind in read(HOME/'features/p6'/(feature+'.json'))['types']}
    for part in scene['scenes'].values():
        if any(node.get('type') in automatic for node in part['nodes']):return True
        if any(k in names for node in part['nodes'] for k,_ in node['props']):return True
        if any(c.get('signal') in names for c in part.get('connections',())):return True
    for row in compiled:
        for op in row['events']:
            if op['op']=='write_call' and op.get('function_name')=='new' and op.get('target',{}).get('t') in automatic:return True
            for value in (op.get('name'),op.get('method'),op.get('property'),op.get('constant')):
                if isinstance(value,dict):value=value.get('name',value.get('v'))
                if isinstance(value,str) and value in names:return True
    return False
def _enabled_plugin_dirs(src):
    raw=settings(src).get('editor_plugins',{}).get('enabled','')
    dirs=[]
    for p in re.findall(r'"(res://[^"]+)"',raw):
        if p.startswith('res://addons/') and '/' in p[13:]:
            dirs.append(p.rsplit('/',1)[0]+'/')
    return tuple(dict.fromkeys(dirs))

def frontend_errors(text,stock,plugin_shutdown=False,enabled_plugins=()):
    errors=[s.strip() for s in text.splitlines() if 'ERROR:' in s or 'Parse Error' in s or 'Failed to load' in s]
    # The headless dummy shader compiler in this exact pinned build has no
    # custom sampler mapping when forwarding TEXTURE to a helper. A real
    # shader language error, a different source location or an unrecognized
    # log must still fail. We retain these lines in the build diagnostics.
    pattern=re.escape(SAMPLER_DIAGNOSTIC)+r'\s+at: _dump_node_code \(servers/rendering/shader_compiler.cpp:1346\)'
    for _ in re.finditer(pattern,text.replace('\\','/')):
        if SAMPLER_DIAGNOSTIC in errors:errors.remove(SAMPLER_DIAGNOSTIC)
    if stock and plugin_shutdown and 'Unloading addon:' in text:
        # Resource leak reports from an editor plugin on shutdown are outside
        # the runtime. Require the teardown contexts and keep the original
        # diagnostics visible. Never exempt project scripts, Parse Errors,
        # missing-resource errors, or EditorImportPlugin callbacks.
        dummy=re.compile(r"ERROR: \d+ RID allocations of type 'PN13RendererDummy14TextureStorage12DummyTextureE' were leaked at exit\.")
        if 'Leaked instance:' in text:
            errors=[s for s in errors if not dummy.fullmatch(s)]
        shutdown=re.search(r'at: cleanup \(core/object/object.cpp:\d+\)(.*)',text,re.S)
        if shutdown:
            tail=shutdown[1]
            path='ERROR: Cannot get path of node as it is not in a scene tree.'
            if path in errors and re.search(re.escape(path)+r'\s+at: get_path \(scene/main/node.cpp:\d+\)',tail):
                errors.remove(path)
            for match in re.finditer(r'(ERROR: \d+ resources still in use at exit\.)\s+at: clear \(core/io/resource.cpp:\d+\)',tail):
                if match[1] in errors:errors.remove(match[1])
        if enabled_plugins:
            # Runtime SCRIPT ERRORs thrown solely inside an enabled editor
            # plugin's non-importer UI/updater hooks (e.g. GitHub release checks
            # or dock styling) during headless `--editor --import` do not affect
            # exported runtime code, which is verified separately without
            # `--editor`. The original lines remain visible in importNotes.
            lines=text.splitlines()
            def _addon_non_importer(fn,path):
                name=fn.strip().rsplit('.',1)[-1]
                if name in IMPORT_PLUGIN_CALLBACKS or '..' in path.split('/'):return False
                return any(path.startswith(prefix) for prefix in enabled_plugins)
            i=0
            while i<len(lines):
                stripped=lines[i].strip()
                if stripped.startswith('SCRIPT ERROR:') and i+1<len(lines):
                    m=_AT_FRAME.match(lines[i+1])
                    if m and _addon_non_importer(m[1],m[2]):
                        ok=True
                        j=i+2
                        if j<len(lines) and lines[j].strip().startswith('GDScript backtrace'):
                            j+=1
                            saw_frame=False
                            while j<len(lines) and lines[j][:1] in (' ','\t') and lines[j].strip().startswith('['):
                                bm=_BT_FRAME.match(lines[j])
                                if not bm or not _addon_non_importer(bm[1],bm[2]):
                                    ok=False
                                    break
                                saw_frame=True
                                j+=1
                            if not saw_frame:ok=False
                        if ok and stripped in errors:
                            errors.remove(stripped)
                        i=j
                        continue
                i+=1
    return errors

def invoke(exe,project,user,args,env=None,*,plugin_shutdown=False,enabled_plugins=()):
    user.mkdir(exist_ok=True,parents=True)
    custom=dict(os.environ,APPDATA=str(user),LOCALAPPDATA=str(user),GDMINI_TRACE_FILE='')
    if 'platform=macos' in PIN['options']:
        custom['HOME']=str(user)
    custom.update(env or {})
    if exe==STOCK and '--verbose' not in args:args=['--verbose',*args]
    result=subprocess.run([exe,'--headless','--path',project,'--log-file',user/'run.log',*args],env=custom,
                          cwd=project,capture_output=True,timeout=110,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    text=(result.stdout+result.stderr).decode('utf8','replace')
    errors=frontend_errors(text,exe==STOCK,plugin_shutdown and '--import' in args,
                           enabled_plugins if '--import' in args else ())
    # In a restricted Windows profile Godot can only read its bundled roots.
    # Do not relax TLS policy. No network operations are used in this importer.
    ca="ERROR: Failed to read the root certificate store."
    if exe==STOCK and 'platform/windows/os_windows.cpp:' in text and 'Loaded builtin CA certificates' in text and errors.count(ca)==1:
        errors.remove(ca)
    detail=(' | '.join(errors) or text[-800:]).strip()
    if errors:
        diagnostic=text[text.find(errors[0])+len(errors[0]):].lstrip()
        if diagnostic.startswith(('at:','<C++','GDScript backtrace')):
            detail+=' | '+' '.join(diagnostic.splitlines()[:3])
    if result.returncode:
        detail=f'exit={result.returncode} '+detail
    if exe==TRACE and errors and not toolchain.verify_recorder(PIN,RECORDER):
        for klass in WEB_RECORDER_ONLY:
            if any(re.search(r'\b'+klass+r'\b',error) for error in errors):
                code='RECORDER_WEBSOCKET' if klass=='WebSocketPeer' else 'RECORDER_MODULE'
                raise Unsupported(code,str(RECORDER),klass,
                                  f'The legacy Recorder lacks {klass}. Install the pinned Web Recorder or full plugin.')
    check(result.returncode==0 and not errors,'FRONTEND',exe.name,'Godot',detail[:950])
    expected=PIN['editor_version'] if exe==STOCK else PIN['version']
    check('Godot Engine v'+expected in text,'VERSION',exe.name,expected)
    return text
def settings(project):
    # Early blockers, not a project.godot parser. Godot determines effective settings.
    cfg=(project/'project.godot').read_text('utf-8-sig')
    sections={}
    name=''
    for line in cfg.splitlines():
        line=line.strip()
        if line.startswith('[') and line.endswith(']'):name=line[1:-1]
        elif line and not line.startswith(';') and '=' in line:
            sections.setdefault(name,{})[line.split('=',1)[0].strip()]=line.split('=',1)[1].strip()
    return sections
def upfront(project,trusted_plugins=False):
    check((project/'project.godot').is_file(),'NO_PROJECT',str(project),'project.godot')
    cfg=settings(project)
    issues=[]
    def block(code,key,feature):
        issues.append(dict(code=code,where='project.godot/'+key,feature=feature,detail='outside the active profile'))

    for k,v in cfg.get('application',{}).items():
        if k.startswith('run/main_scene.'):block('OVERRIDE','application/'+k,'feature override')
    plugins=cfg.get('editor_plugins',{}).get('enabled','')
    for p in re.findall(r'"(res://[^"]+)"',plugins):
        if p!='res://addons/gdmini/plugin.cfg' and not trusted_plugins:block('IMPORT_PLUGIN','editor_plugins',p)
        if trusted_plugins and (not p.startswith('res://addons/') or '..' in p.split('/') or '\\' in p):
            block('PLUGIN_PATH','editor_plugins',p)
    if any(project.rglob('*.gdextension')):block('NATIVE_EXTENSION','extensions','GDExtension')
    return issues
def files(project):
    # Ignore data that belongs to the editor, not to the game.
    def walk(path):
        for p in sorted(path.iterdir(),key=lambda x:x.name):
            if p.name.startswith('.') or p.name in ['node_modules','export_presets.cfg','export_credentials.cfg']:continue
            check(not p.is_symlink() and not getattr(p,'is_junction',lambda: False)(),'LINK',p.name,'symlink')
            if p.is_dir():
                if (p/'.gdignore').exists() or p==project/'addons/gdmini':continue
                yield from walk(p)
            elif p.is_file():yield p
    return walk(project)
def stage(project,dst,trusted_plugins=False):
    check(not dst.is_relative_to(project),'PROJECT_ROOT',str(project),'workspace contains temporary output')
    for p in files(project):
        q=dst/p.relative_to(project)
        q.parent.mkdir(exist_ok=True,parents=True)
        shutil.copyfile(p,q)
    # Never activate the export plugin inside the disposable importer.
    settings_file=dst/'project.godot'
    text=settings_file.read_text('utf-8-sig')
    if trusted_plugins:
        enabled=settings(project).get('editor_plugins',{}).get('enabled','')
        plugins=[p for p in re.findall(r'"(res://[^"]+)"',enabled) if p!='res://addons/gdmini/plugin.cfg']
        for path in plugins:
            file=(dst/path[6:]).resolve()
            check(file.is_relative_to(dst.resolve()) and file.is_file() and file.name=='plugin.cfg',
                  'PLUGIN_PATH','project.godot/editor_plugins',path)
        section=('[editor_plugins]\nenabled=PackedStringArray('+','.join(json.dumps(p,ensure_ascii=False) for p in plugins)+')\n\n'
                 if plugins else '')
    else:section=''
    text=re.sub(r'(?ms)^\[editor_plugins\][ \t]*\n.*?(?=^\[|\Z)',lambda _:section,text)
    settings_file.write_text(text,'utf8',newline='\n')
    check(not (dst/'__gdmini.gd').exists(),'PATH_CONFLICT','res://__gdmini.gd','reserved build file')
    if trusted_plugins:
        from import_settings import remember
        remember(dst,enabled)
def import_assets(src,profile,import_settings=None):
    # On a fresh checkout Godot initializes ThemeDB before the editor has
    # built .godot/imported/*.fontdata. CSV-generated translations and the
    # cursor image can also be missing. Defer these settings in the disposable
    # import copy. Both subsequent engine runs see the exact file.
    config=src/'project.godot'
    original=config.read_bytes()
    overrides=b''
    if import_settings is not None:
        from import_settings import prepare
        overrides=prepare(src,original,import_settings)
    enabled_plugins=_enabled_plugin_dirs(src)
    plugins=bool(enabled_plugins)
    if plugins:
        # Initialize EditorSettings before activating plugins. On a completely
        # clean editor profile settings such as code font size can be nil until
        # the first editor exit. No project or plugin code runs in this step.
        with tempfile.TemporaryDirectory(dir=profile.parent) as d:
            empty=Path(d)
            (empty/'project.godot').write_text('config_version=5\n','utf8')
            invoke(STOCK,empty,profile,['--editor','--import'])
    section=b''
    kept=[]
    # On macOS the headless editor can open the main scene during --import.
    # Instantiating particle materials there leaks a dummy shader at shutdown.
    # Only defer this in the disposable import copy, outside plugin imports.
    defer_scene='platform=macos' in PIN['options'] and not plugins
    for line in original.splitlines(keepends=True):
        stripped=line.strip()
        if stripped.startswith(b'['):
            section=stripped.split(b']',1)[0]
        if (defer_scene and section==b'[application' and re.match(rb'run/main_scene\s*=',stripped) or
            section==b'[gui' and re.match(rb'theme/custom_font\s*=',stripped) or
            section==b'[internationalization' and re.match(rb'locale/translations(?:\.[^=]+)?\s*=',stripped) or
            section==b'[display' and re.match(rb'mouse_cursor/custom_image\s*=',stripped)):
            continue
        kept.append(line)
    staged=b''.join(kept)
    if overrides:
        # Keep config_version at the top, before any section.
        header=re.search(rb'(?m)^[ \t]*\[',staged)
        at=header.start() if header else len(staged)
        staged=staged[:at]+b'\n'+overrides+staged[at:]
    try:
        if staged!=original:config.write_bytes(staged)
        return invoke(STOCK,src,profile,['--editor','--import','--verbose'],
                      plugin_shutdown=plugins,enabled_plugins=enabled_plugins)
    finally:
        if staged!=original:
            config.write_bytes(original)


def _first_diff(a,b,path='$'):
    if type(a) is not type(b):
        return f'{path}: type {type(a).__name__} vs {type(b).__name__}'
    if isinstance(a,dict):
        ka,kb=set(a),set(b)
        if ka!=kb:
            only_a=sorted(ka-kb)[:3];only_b=sorted(kb-ka)[:3]
            return f'{path}: keys official_only={only_a} recorder_only={only_b}'
        for k in sorted(a):
            d=_first_diff(a[k],b[k],f'{path}.{k}')
            if d:return d
        return None
    if isinstance(a,list):
        if len(a)!=len(b):
            return f'{path}: len {len(a)} vs {len(b)}'
        for i,(x,y) in enumerate(zip(a,b)):
            d=_first_diff(x,y,f'{path}[{i}]')
            if d:return d
        return None
    if a!=b:
        sa=repr(a);sb=repr(b)
        if len(sa)>120:sa=sa[:117]+'...'
        if len(sb)>120:sb=sb[:117]+'...'
        return f'{path}: official={sa} vs recorder={sb}'
    return None

def extract(project, trusted_plugins=False, script_roots=(), resource_scope=None, import_settings=None, *, discovery=None, variant=None):
    if import_settings is not None:
        check(trusted_plugins,'IMPORT_SETTINGS','--import-settings','requires --trusted-plugins')
    if resource_scope is not None:
        from p6_script_resources import resource_scope as normalize_scope
        resource_scope=normalize_scope(resource_scope)
    issues=upfront(project,trusted_plugins)
    if issues:return None,[],issues
    toolcheck()
    with temp_dir(prefix='gdmini-scan-',project=project) as d:
        wd=Path(d);src=wd/'project';user=wd/'user'
        stage(project,src,trusted_plugins)
        if variant is not None:
            from export_variant import apply_variant
            apply_variant(src,variant)
        importlog=import_assets(src,wd/'import-profile',import_settings)
        shutil.copyfile(HERE/'read.gd',src/'__gdmini.gd')
        codecs=[]
        for codec in sorted((HERE/'codecs').glob('*.gd')):
            dest=src/'__gdmini_codecs'/codec.name
            check(not dest.exists(),'PATH_CONFLICT',dest.name,'reserved build file')
            dest.parent.mkdir(exist_ok=True)
            shutil.copyfile(codec,dest)
            codecs.append('res://__gdmini_codecs/'+codec.name)
        # Use official import semantics for the scene. Verify the recorder sees the same structure.
        out=src/'.godot/gdmini-state.json'
        args=['--script','res://__gdmini.gd','--quit-after','5']
        from dependencies import references
        persistent=sorted('res://'+f.relative_to(project).as_posix()[:-len(f.suffix)]
                          for f in files(project) if f.suffix in ('.import','.uid'))
        extra=set()
        ui_defaults=set()
        from project_values import SETTINGS
        from p6_script_resources import requested_settings
        requested_metadata=set()
        requested_resources=set()
        input_all=False
        requested_properties=set()
        explicit_scope=resource_scope is not None
        auto_res=set()
        _assets_exts={'tscn','scn','tres','res','png','webp','jpg','jpeg','svg','wav','ogg','mp3','po'}
        proj_files_rel=['res://'+f.relative_to(project).as_posix() for f in files(project)]
        # Each iteration adds a previously unseen key from a static compiler
        # operand. The number of possible rounds is bounded by actual files.
        while True:
            save(src/'.godot/gdmini-request.json',dict(persistent=persistent,extra=sorted(extra),codecs=codecs,
                                                       discover_classes=discovery is not None,
                                                       runtime_tools=trusted_plugins,input_defaults=sorted(ui_defaults),input_all=input_all,
                                                       resource_settings=sorted(requested_resources),
                                                       setting_probes=sorted(requested_metadata),
                                                       public_settings={k:SETTINGS[k] for k in sorted(requested_metadata) if k in SETTINGS},
                                                       property_types=sorted(requested_properties),
                                                       metadata_fields=(resource_scope or {}).get('dynamicProperties',[]),
                                                       class_paths=(resource_scope or {}).get('dynamicClasses',[]),
                                                       metadata_methods=(resource_scope or {}).get('dynamicMethods',[])
                                                           if (resource_scope or {}).get('scriptMetadata') else [],
                                                       resource_scope=resource_scope['resources'] if resource_scope else []))
            stock_log=invoke(STOCK,src,user,args)
            check(out.is_file(),'SCENE_READ','project.godot','empty result')
            scene=read(out)
            out.replace(wd/'official.json')
            if scene['issues']:
                return scene,[],[dict(code='SCENE_FEATURE',detail='unsupported by scene reader',**i) for i in scene['issues']]
            events=wd/'trace.ndjson'
            events.write_bytes(b'')
            trace_log=invoke(TRACE,src,user,args,{'GDMINI_TRACE_FILE':str(events)})
            if not out.is_file():
                check(False,'SCENE_MISMATCH','project.godot','official vs recorder','recorder produced no state file')
            rec_scene=read(out)
            if rec_scene!=scene:
                diff=_first_diff(scene,rec_scene) or 'content differs'
                check(False,'SCENE_MISMATCH','project.godot','official vs recorder',diff[:950])
            if SAMPLER_DIAGNOSTIC in stock_log+trace_log:
                check(stock_log.count(SAMPLER_DIAGNOSTIC)==trace_log.count(SAMPLER_DIAGNOSTIC) and
                      any(s['kind']=='Shader' and re.search(r'\w+\s*\(\s*TEXTURE\s*,',s['code'])
                          for s in scene.get('catalog',{}).values()),
                      'FRONTEND','shader_compiler.cpp:1346','unmatched sampler diagnostic')
                if SAMPLER_DIAGNOSTIC not in importlog:importlog+='\n'+SAMPLER_DIAGNOSTIC
            out.unlink()
            compiled=[json.loads(x) for x in events.read_text('utf8').splitlines() if x.strip()]
            inner_by_owner={(s['outer'],s['global_name']):k for k,s in scene['scripts'].items() if 'outer' in s}
            for r in compiled:
                mapped=inner_by_owner.get((r['path'],r.get('owner')))
                if mapped:
                    r['path']=mapped
                    if r.get('events'):r['events'][0]['script']=mapped
            compiled=[r for r in compiled if r['path'] in scene['scripts']]
            check(all(r['format']==PIN['protocol'] for r in compiled),'PROTOCOL','scripts','protocol '+str(PIN['protocol']))
            # Auto-discover project data resources referenced by formatted res://%s / res://%d templates
            if not explicit_scope or discovery is not None:
                for r in compiled:
                    for ev in r['events']:
                        if ev['op'] not in ('add_or_get_constant','add_local_constant'):continue
                        c=ev.get('constant',{})
                        v=c.get('v')
                        if c.get('t') in ('String','StringName') and isinstance(v,str) and v.startswith('res://') and '%' in v:
                            # Convert printf-style template into a strict regex matching project files
                            parts=re.split(r'%[0-9.]*[sdif]',v)
                            if len(parts)>=2 and '.' in parts[-1]:
                                ext=parts[-1].rsplit('.',1)[-1].lower()
                                if ext in _assets_exts:
                                    pat=re.compile('^'+'.+'.join(re.escape(p) for p in parts)+'$')
                                    for pf in proj_files_rel:
                                        if pat.match(pf):auto_res.add(pf)
                if auto_res and not explicit_scope and discovery is None:
                    resource_scope=dict(version=1,resources=sorted(auto_res),includeLinked=False)
            if discovery is not None:
                discovery.update(templates=sorted(auto_res), records=compiled, scene=scene)
            if resource_scope:
                scene['resourceScope']=resource_scope
            if discovery is None and (trusted_plugins or resource_scope and 'dynamicMethods' in resource_scope):
                from p6_script_profile import profile_program
                from p6_script_resources import bind_loads
                from registry import Registry
                scene,compiled=profile_program(scene,compiled,Registry(),script_roots)
                requested=requested_settings(compiled)
                requested_metadata.update(requested)
                # A class not yet captured can itself define a static setting
                # accessor. Discover the complete script surface first, then
                # require a finite resource proof for every dynamic load.
                scripts=set()
                for _,where,key,_ in references(compiled,scripts_only=True):
                    if scene['aliases'].get(key,key) in scene['scripts']:continue
                    check(key not in extra,'MISSING_SCRIPT',where,key)
                    if key.startswith('res://'):check((project/key[6:]).is_file(),'MISSING_SCRIPT',where,key)
                    scripts.add(key)
                if scripts or not requested<=requested_resources:
                    extra.update(scripts)
                    requested_resources.update(requested)
                    continue
                compiled=bind_loads(scene,compiled)
            # Public typed settings are available to ordinary exports too.
            # They grant no authority to load resources or access other data.
            metadata=requested_settings(compiled)
            if not metadata<=requested_metadata:
                requested_metadata.update(metadata)
                continue
            from p6_script_introspection import requested as requested_native
            properties=requested_native(compiled)
            loaded=set(scene['scenes'])|set(scene['textures'])|set(scene['rectangles'])|set(scene.get('catalog',{}))|set(scene['scripts'])
            added=set()
            for _,where,key,usage in references(compiled,scene.get('resourceSettings'),resource_scope,discover=discovery is not None):
                if scene['aliases'].get(key,key) in loaded:continue
                check(key not in extra,'MISSING_RESOURCE',where,key)
                if key.startswith('res://'):
                    check((project/key[6:]).is_file(),'MISSING_RESOURCE',where,key)
                added.add(key)
            # Godot's built-in UI actions exist even without an [input] section.
            # Ask both readers for the actual defaults used by typed constants.
            # Do not expand every project's action table or scan source text.
            mentioned={c['v'] for row in compiled for op in row['events']
                       if op['op']=='add_or_get_constant' for c in [op['constant']]
                       if c.get('t') in ('String','StringName') and isinstance(c.get('v'),str)
                       and c['v'].startswith('ui_') and c['v'] not in scene['actions']}
            if uses_focus(scene,compiled):
                mentioned.update(FOCUS_ACTIONS-scene['actions'].keys())
                dialogs=('AcceptDialog','ConfirmationDialog')
                if ('ui_close_dialog' not in scene['actions'] and
                    (any(n.get('type') in dialogs for part in scene['scenes'].values() for n in part['nodes']) or
                     any(e.get('function_name')=='new' and e.get('target',{}).get('t') in dialogs
                         for row in compiled for e in row['events'] if e.get('op')=='write_call'))):
                    mentioned.add('ui_close_dialog')
            mentioned.update(v for data in scene['scenes'].values() for n in data['nodes']
                             if n.get('type')=='TouchScreenButton' for k,v in n['props']
                             if k=='action' and isinstance(v,str) and v.startswith('ui_') and v not in scene['actions'])
            enumerate_actions=any(isinstance(op.get('method'),dict) and op['method'].get('class')=='InputMap'
                                  and op['method'].get('name')=='get_actions' for row in compiled for op in row['events'])
            if not added and mentioned<=ui_defaults and properties<=requested_properties and (input_all or not enumerate_actions):break
            input_all|=enumerate_actions
            requested_properties.update(properties)
            ui_defaults.update(mentioned)
            extra.update(added)
        scene['importNotes']=[l.strip() for l in importlog.splitlines() if 'ERROR:' in l]
        return scene,compiled,[]
