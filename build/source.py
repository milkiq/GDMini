"""Front end. Use only trusted Godot projects. Temporary copy isolates writes, not execution."""
from pathlib import Path
import hashlib, json, os, re, shutil, subprocess, tempfile, collections
HOME=Path(__file__).resolve().parents[1]
HERE=HOME/'build'
CACHE=Path(os.environ.get("GDMINI_TOOLS",HOME/'.local')).resolve()
PIN=json.loads((HERE/'toolchain.json').read_text('utf8'))
STOCK=CACHE/PIN['editor_console']
RECORDER=CACHE/PIN['recorder_dir']
TRACE=RECORDER/'godot.windows.template_debug.x86_64.console.exe'
API=HOME/'tools/extension_api.json' if (HOME/'tools/extension_api.json').is_file() else CACHE/'extension_api.json'
_CUSTOM_STOCK=False
_CUSTOM_RECORDER=False

def _resolve_godot(path_str):
    p=Path(path_str).resolve()
    if p.is_dir():
        for name in (PIN['editor_console'],PIN['editor_console'].replace('_console','')):
            cand=p/name
            if cand.is_file():return cand
    if p.is_file() and not p.name.endswith('_console.exe') and p.name.endswith('.exe'):
        sib=p.with_name(p.name[:-4]+'_console.exe')
        if sib.is_file():return sib
    return p

def _resolve_recorder(path_str):
    p=Path(path_str).resolve()
    if p.is_file():
        return p.parent,p
    for name in ('godot.windows.template_debug.x86_64.console.exe',
                 'godot.windows.template_debug.x86_64.exe',
                 'godot.linuxbsd.template_debug.x86_64'):
        cand=p/name
        if cand.is_file():return p,cand
    return p,p/'godot.windows.template_debug.x86_64.console.exe'

def configure_tools(godot_exe=None,recorder=None):
    global STOCK,RECORDER,TRACE,API,_CUSTOM_STOCK,_CUSTOM_RECORDER
    if (HOME/'tools/extension_api.json').is_file():
        API=HOME/'tools/extension_api.json'
    else:
        API=CACHE/'extension_api.json'
    g_src=godot_exe or os.environ.get('GDMINI_GODOT')
    if g_src:
        STOCK=_resolve_godot(g_src)
        _CUSTOM_STOCK=True
    else:
        STOCK=CACHE/PIN['editor_console']
        _CUSTOM_STOCK=False
    r_src=recorder or os.environ.get('GDMINI_RECORDER')
    if not r_src and (HOME/'bin').is_dir():
        _,cand=_resolve_recorder(HOME/'bin')
        if cand.is_file():r_src=str(HOME/'bin')
    if r_src:
        RECORDER,TRACE=_resolve_recorder(r_src)
        _CUSTOM_RECORDER=True
    else:
        RECORDER=CACHE/PIN['recorder_dir']
        TRACE=RECORDER/'godot.windows.template_debug.x86_64.console.exe'
        _CUSTOM_RECORDER=False

def temp_dir(prefix='gdmini-',project=None):
    parent=None
    if CACHE.is_dir():
        if project is None or not CACHE.resolve().is_relative_to(Path(project).resolve()):
            parent=CACHE
    return tempfile.TemporaryDirectory(prefix=prefix,dir=parent)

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
def toolcheck():
    pin=PIN
    if _CUSTOM_RECORDER:
        check(TRACE.is_file(),'MISSING_RECORDER',str(TRACE),'GDScript recorder',
              '未找到自定义 GDScript 记录器二进制，请在构建台设置正确的 Recorder 目录或将文件放入 addons/gdmini/sdk/bin/')
    else:
        for name,expected in pin['binaries'].items():
            p=RECORDER/name
            check(p.is_file() and sha(p.read_bytes())==expected,'MISSING_RECORDER',name,pin['release'],
                  f'未找到匹配版本 ({pin["commit"][:9]}) 的 GDScript 记录器，请配置 Recorder 路径')
    check(API.is_file() and sha(API.read_bytes())==pin['api_sha256'],'API_VERSION',API.name,'ClassDB')
    if _CUSTOM_STOCK:
        check(STOCK.is_file(),'MISSING_EDITOR',str(STOCK),'Godot 4.8',
              '未找到 Godot 4.8 编辑器可执行文件，请检查 --godot-exe 参数')
    else:
        for k in (STOCK,STOCK.with_name(STOCK.name.replace('_console',''))):
            check(k.is_file() and sha(k.read_bytes())==pin['editor'][k.name],'EDITOR_VERSION',k.name,pin['release'])
SAMPLER_DIAGNOSTIC='ERROR: Condition "!actions.custom_samplers.has(function->arguments[j].tex_builtin)" is true. Continuing.'
FOCUS_ACTIONS=frozenset(('ui_accept','ui_left','ui_right','ui_up','ui_down','ui_focus_prev','ui_focus_next'))

def uses_focus(scene,compiled):
    # GUI focus navigation consumes actions internally. Infer the dependency
    # from the same member manifest as linking, never from game source text.
    focus=read(HOME/'features/p6/gui_focus.json')
    names={k.split('.',1)[1] for k in focus['members']}
    for part in scene['scenes'].values():
        if any(k in names for node in part['nodes'] for k,_ in node['props']):return True
        if any(c.get('signal') in names for c in part.get('connections',())):return True
    for row in compiled:
        for op in row['events']:
            for value in (op.get('name'),op.get('method'),op.get('property'),op.get('constant')):
                if isinstance(value,dict):value=value.get('name',value.get('v'))
                if isinstance(value,str) and value in names:return True
    return False
def frontend_errors(text,stock,plugin_shutdown=False):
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
        # diagnostics visible. Never exempt script or missing-resource errors.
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
    return errors

def invoke(exe,project,user,args,env=None,*,plugin_shutdown=False):
    user.mkdir(exist_ok=True,parents=True)
    custom=dict(os.environ,APPDATA=str(user),LOCALAPPDATA=str(user),GDMINI_TRACE_FILE='')
    custom.update(env or {})
    if exe==STOCK and '--verbose' not in args:args=['--verbose',*args]
    result=subprocess.run([exe,'--headless','--path',project,'--log-file',user/'run.log',*args],env=custom,
                          cwd=project,capture_output=True,timeout=110,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    text=(result.stdout+result.stderr).decode('utf8','replace')
    errors=frontend_errors(text,exe==STOCK,plugin_shutdown and '--import' in args)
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
    # built .godot/imported/*.fontdata. Defer only the project font setting
    # in the disposable copy. Both subsequent engine runs see the exact file.
    config=src/'project.godot'
    original=config.read_bytes()
    overrides=b''
    if import_settings is not None:
        from import_settings import prepare
        overrides=prepare(src,original,import_settings)
    plugins=bool(settings(src).get('editor_plugins',{}).get('enabled'))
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
    for line in original.splitlines(keepends=True):
        stripped=line.strip()
        if stripped.startswith(b'['):
            section=stripped.split(b']',1)[0]
        if (section==b'[gui' and re.match(rb'theme/custom_font\s*=',stripped) or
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
        return invoke(STOCK,src,profile,['--editor','--import','--verbose'],plugin_shutdown=plugins)
    finally:
        if staged!=original:
            config.write_bytes(original)


def extract(project, trusted_plugins=False, script_roots=(), resource_scope=None, import_settings=None):
    if import_settings is not None:
        check(trusted_plugins,'IMPORT_SETTINGS','--import-settings','requires --trusted-plugins')
    if resource_scope is not None:
        from p6_script_resources import resource_scope as normalize_scope
        resource_scope=normalize_scope(resource_scope)
    issues=upfront(project,trusted_plugins)
    if issues:return None,[],issues
    toolcheck()
    proj_resolved=Path(project).resolve()
    scan_parent=CACHE if (CACHE.is_dir() and not CACHE.resolve().is_relative_to(proj_resolved)) else None
    with tempfile.TemporaryDirectory(prefix='gdmini-scan-',dir=scan_parent) as d:
        wd=Path(d);src=wd/'project';user=wd/'user'
        stage(project,src,trusted_plugins)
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
        persistent=sorted('res://'+f.relative_to(project).as_posix().removesuffix('.import')
                          for f in files(project) if f.name.endswith('.import'))
        extra=set()
        ui_defaults=set()
        requested_resources=set()
        requested_properties=set()
        # Each iteration adds a previously unseen key from a static compiler
        # operand. The number of possible rounds is bounded by actual files.
        while True:
            save(src/'.godot/gdmini-request.json',dict(persistent=persistent,extra=sorted(extra),codecs=codecs,
                                                       runtime_tools=trusted_plugins,input_defaults=sorted(ui_defaults),
                                                       resource_settings=sorted(requested_resources),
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
            check(out.is_file() and read(out)==scene,'SCENE_MISMATCH','project.godot','official vs recorder')
            if SAMPLER_DIAGNOSTIC in stock_log+trace_log:
                check(stock_log.count(SAMPLER_DIAGNOSTIC)==trace_log.count(SAMPLER_DIAGNOSTIC) and
                      any(s['kind']=='Shader' and re.search(r'\w+\s*\(\s*TEXTURE\s*,',s['code'])
                          for s in scene.get('catalog',{}).values()),
                      'FRONTEND','shader_compiler.cpp:1346','unmatched sampler diagnostic')
                if SAMPLER_DIAGNOSTIC not in importlog:importlog+='\n'+SAMPLER_DIAGNOSTIC
            out.unlink()
            compiled=[json.loads(x) for x in events.read_text('utf8').splitlines() if x.strip()]
            compiled=[r for r in compiled if r['path'] in scene['scripts']]
            check(all(r['format']==PIN['protocol'] for r in compiled),'PROTOCOL','scripts','protocol '+str(PIN['protocol']))
            if resource_scope:
                scene['resourceScope']=resource_scope
            if trusted_plugins or resource_scope and 'dynamicMethods' in resource_scope:
                from p6_script_profile import profile_program
                from p6_script_resources import requested_settings,bind_loads
                from registry import Registry
                scene,compiled=profile_program(scene,compiled,Registry(),script_roots)
                requested=requested_settings(compiled)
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
            from p6_script_introspection import requested as requested_native
            properties=requested_native(compiled)
            loaded=set(scene['scenes'])|set(scene['textures'])|set(scene['rectangles'])|set(scene.get('catalog',{}))|set(scene['scripts'])
            added=set()
            for _,where,key,usage in references(compiled,scene.get('resourceSettings'),resource_scope):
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
            if not added and mentioned<=ui_defaults and properties<=requested_properties:break
            requested_properties.update(properties)
            ui_defaults.update(mentioned)
            extra.update(added)
        scene['importNotes']=[l.strip() for l in importlog.splitlines() if 'ERROR:' in l]
        return scene,compiled,[]
