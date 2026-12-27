"""Resolve named property operations against finite native and script class sets."""
from source import check

def common_type(reg,a,b,loc,name):
    if not a:return b
    if not b:return a
    if a==b or a in reg.lineage(b):return a
    if b in reg.lineage(a):return b
    # A linked script property may have a completely different type from a
    # property of an unrelated native class. A read has no narrower fact.
    check(isinstance(a,str) and isinstance(b,str),'AMBIGUOUS_FIELD',loc,name)
    return 'Variant'

def _guard(reg,ty,loc):
    if ty in ('','Nil','Variant'):return 'Variant'
    if ty in ('bool','int','float','String','StringName','NodePath','Dictionary','Array',
              'Color','Vector2','Vector2i','Vector3','Vector3i','Rect2','Rect2i'):return ty
    if ty.startswith('script:') and reg.script(ty):return [ty]
    # Some declared ClassDB bases (e.g. Texture) have no runtime constructor.
    # Test the nearest implemented descendants, never a broader Resource.
    if ty in reg.native:
        roots=[ty] if ty in reg.classes else sorted(c for c in reg.classes if ty in reg.lineage(c)
            and not any(t in reg.classes and t!=c and ty in reg.lineage(t) for t in reg.lineage(c)))
        if roots:
            for t in roots:reg.use(t,loc)
            return roots
    check(False,'SCRIPT_FIELD_TYPE',loc,ty,'no checked dynamic assignment for this type')

def assignment(reg,base,name,value,targets,native,loc):
    """A dictionary key is not a property. Keep that path separate even when
    the key collides with an actual script slot or a native setter."""
    variant=base['type']=='Variant'
    groups={}
    def add(kind,cls,ty):
        ty=reg.global_names.get(ty,ty)
        group=groups.setdefault(ty,dict(targets=[],native=[]))
        group[kind].append(cls)
    for path in targets:add('targets',path,reg.scripts[path]['field_types'][name])
    for owner in native:add('native',owner,reg.prop(owner,name,loc,True))
    source=value['type']
    clauses=[]
    for ty,group in groups.items():
        if not variant and source!='Variant':
            compatible=(ty==source or ty in ('','Variant','Nil') or
                ty in reg.lineage(source) or source in reg.lineage(ty) or
                source=='Nil' and 'Object' in reg.lineage(ty) or
                ty in ('String','StringName','NodePath') and source in ('String','StringName','NodePath') or
                ty in ('int','float') and source in ('int','float'))
            if not compatible:continue
        clauses.append(dict(**group,guard=_guard(reg,ty,loc)))
    check(variant or clauses,'SCRIPT_FIELD_TYPE',loc,name,'no writable receiver accepts '+source)
    reg.feature('collections',loc)
    return dict(kind='linked_field_set',type='Nil',source=base,name=name,value=value,
                clauses=clauses,dictionary=variant)
