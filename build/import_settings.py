"""Narrow, import-only ProjectSettings for enabled editor plugins."""
import json,re
from pathlib import Path
from source import Unsupported,check,sha

# Godot 4.8 ProjectSettings plus the dynamic namespaces for editor plugins,
# autoloads, imports, groups and globals. A same-named addon cannot own these.
SYSTEM=set("""accessibility animation application audio autoload collada compression
config_version debug display dotnet editor editor_plugins editor_settings filesystem global_group
global_script_classes _global_script_classes _global_script_class_icons gui importer_defaults input input_devices internationalization
layer_names memory navigation network physics rendering shader_globals threading xr""".split())
KEY=re.compile(r'[A-Za-z_][A-Za-z0-9_-]*(?:/[A-Za-z_][A-Za-z0-9_-]*)+')
STAGES={}

def require(ok,detail,feature='--import-settings'):
    check(ok,'IMPORT_SETTINGS','gdmini.import.json',feature,detail)

def _unique(pairs):
    obj={}
    for key,value in pairs:
        require(key not in obj,'duplicate JSON key',key)
        obj[key]=value
    return obj

def declaration(spec):
    if isinstance(spec,(str,Path)):
        try:spec=json.loads(Path(spec).read_text('utf-8-sig'),object_pairs_hook=_unique)
        except (OSError,ValueError,RecursionError) as error:
            raise Unsupported('IMPORT_SETTINGS','--import-settings','unreadable JSON',str(error)) from error
    require(type(spec)==dict and set(spec)=={'version','settings'} and
            type(spec['version'])==int and spec['version']==1,'expected version 1 and settings')
    values=spec['settings']
    require(type(values)==dict and values,'expected a nonempty settings object')
    for key,value in values.items():
        require(type(key)==str and KEY.fullmatch(key) and key.split('/')[0].lower() not in SYSTEM,
                'expected plugin namespace and plain setting name',str(key))
        require(type(value)==bool or type(value)==int and -(2**63)<=value<2**63,
                'expected bool or signed 64-bit int',key)
    return {'version':1,'settings':dict(sorted(values.items()))}

def remember(src,enabled):
    # Never turn a raw project path into an editable import staging area.
    for p in tuple(STAGES):
        if not p.exists():STAGES.pop(p,None)
    STAGES[src.resolve()]=(src.stat().st_ino,enabled,sha((src/'project.godot').read_bytes()))

def _conflicts(text,values,override=False):
    section=''
    for line in text.splitlines():
        line=line.strip()
        if not line or line.startswith(';'):continue
        if line.startswith('[') and ']' in line:
            section,_,line=line[1:].partition(']')
            section=section.strip()
        key,sep,value=line.partition('=')
        if not sep:continue
        key=key.strip()
        if key.startswith('"'):
            try:key=json.loads(key)
            except ValueError:require(False,'cannot verify quoted project setting',key)
        else:key=''.join(key.split())
        name=((section+'/' if section else '')+key).split('.',1)[0]
        require(name not in values,'already set in project or override',name)
        require(not override or name!='editor_plugins/enabled','override changes enabled plugins',name)
        if name=='application/config/project_settings_override':
            require(value.strip()=='""','cannot verify external settings override',name)

def prepare(src,original,spec):
    values=declaration(spec)['settings']
    stamp=STAGES.get(src.resolve())
    require(stamp and stamp[0]==src.stat().st_ino and stamp[2]==sha(original),
            'an unchanged trusted staged project is required')
    require(not (src/'project.binary').exists(),'binary settings take precedence over project.godot')
    text=original.decode('utf-8-sig')
    _conflicts(text,values)
    override=src/'override.cfg'
    if override.is_file():_conflicts(override.read_text('utf-8-sig'),values,True)
    match=re.fullmatch(r'PackedStringArray\s*\((.*?)\)\s*(?:;.*)?',stamp[1])
    require(match,'expected a list of enabled editor plugins')
    try:enabled=json.loads('['+match[1]+']')
    except ValueError:require(False,'invalid enabled plugin list')
    require(all(type(p)==str for p in enabled) and len(set(enabled))==len(enabled),'duplicate or invalid enabled plugins')
    # Use fully qualified keys in the global section. Godot joins section and
    # local key with '/' when loading, so no existing section needs rewriting.
    result=[]
    for name,value in values.items():
        plugin=name.split('/')[0]
        cfg='addons/'+plugin+'/plugin.cfg'
        file=src/cfg
        require('res://'+cfg in enabled and file.is_file() and file.resolve().is_relative_to(src.resolve()),
                'plugin must be enabled and own this namespace',name)
        result.append(name+'='+json.dumps(value)+'\n')
    return ''.join(result).encode('ascii')
