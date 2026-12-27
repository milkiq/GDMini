"""Bind each writable .tres path to one proven, data-only Resource class."""
from audio_storage_bindings import user_path
from registry import symbol
from source import check

_DATA = set(('bool int float String StringName NodePath Vector2 Vector2i Vector3 Vector3i Vector4 '
             'Vector4i Color Rect2 Rect2i Transform2D Quaternion Basis Transform3D AABB Plane '
             'Array Dictionary PackedByteArray PackedInt32Array PackedInt64Array PackedFloat32Array '
             'PackedFloat64Array PackedStringArray PackedVector2Array PackedVector3Array '
             'PackedColorArray PackedVector4Array').split())
_CALLS = ('write_call_method_bind','write_call_method_bind_validated')


def user_slot(key):
    return isinstance(key,str) and key.startswith('user://') and key.endswith('.tres')


def _constant(address,constants):
    spec=constants.get(address.get('i'),{}) if address.get('m')=='const' else {}
    value=spec.get('v')
    if spec.get('t')=='int' and isinstance(value,str) and value.isdecimal() and len(value)<=18:
        return int(value)
    return value


def _fields(info,script):
    fields=[]
    for name in info['exports']:
        name=symbol(name,script)
        ty=info.get('field_types',{}).get(name)
        check(ty in _DATA and name not in ('script','resource_name','resource_path'),
              'SAVE_FIELD',script,name,'only statically declared data fields can be saved')
        fields.append([name,ty])
    return fields


def link_slots(raw,records):
    slots={}
    reads=[]
    for row in records:
        constants={}
        line=0
        for e in row['events']:
            op=e['op']
            if op in ('add_or_get_constant','add_local_constant'):
                constants[e['out']]=e['constant']
            if op=='write_newline':line=e['line']
            if op in _CALLS:
                owner,name=e['method']['class'],e['method']['name']
            elif op=='write_call_gdscript_utility' and e['function']=='load':
                owner,name='ResourceLoader','load'
            else:continue
            args=e['arguments']
            loc=f"{row['path']}:{line}"
            if (owner,name)==('ResourceSaver','save'):
                path=_constant(args[1],constants) if len(args)>=2 else None
                check(user_slot(path),'SAVE_PATH',loc,str(path),'use a constant user:// path ending in .tres')
                user_path(path,loc)
                script=args[0].get('t','').removeprefix('script:')
                info=raw['scripts'].get(script)
                check(info and info['base']=='Resource' and 'outer' not in info and not info.get('abstract'),
                      'SAVE_TYPE',loc,script,'a concrete statically typed GDScript Resource is required')
                flags=_constant(args[2],constants) if len(args)>2 else 0
                check(type(flags)==int and not flags & ~12,'SAVE_FLAGS',loc,str(flags),'supported flags are CHANGE_PATH and OMIT_EDITOR_PROPERTIES')
                check(path not in slots or slots[path][1]==script,'SAVE_TYPE',loc,path,'one script type per save slot')
                slots[path]=[path,script,_fields(info,script)]
            elif (owner,name)==('ResourceLoader','load') and args:
                path=_constant(args[0],constants)
                if not user_slot(path):continue
                user_path(path,loc)
                mode=_constant(args[2],constants) if len(args)>2 else 1
                check(type(mode)==int and mode in (0,1,3),'CACHE_MODE',loc,str(mode))
                hint=_constant(args[1],constants) if len(args)>1 else ''
                check(hint in ('','Resource'),'RESOURCE_HINT',loc,str(hint))
                reads.append((loc,path))
    for loc,path in reads:
        check(path in slots,'SAVE_UNBOUND',loc,path,'expected a typed ResourceSaver.save call for this slot')
    return dict(sorted(slots.items()))
