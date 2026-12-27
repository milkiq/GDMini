"""Lower the checked GLES-compatible subset of a Godot canvas shader.

No GDScript or host language is interpolated here. Stock Godot validates the
source and provides reflected uniform names. Project text is emitted as JSON
strings, for the GL driver only. Unknown Godot-specific features fail closed.
"""
import math
import re
from source import check

decl=re.compile(r'\buniform\s+(bool|float|int|vec2|vec4|sampler2D)\s+([A-Za-z_]\w*)\s*(?::\s*([^;=]+))?(?:=\s*([^;]+))?;')
hints={'repeat_enable','repeat_disable','filter_linear','filter_nearest','filter_linear_mipmap',
       'filter_nearest_mipmap','hint_screen_texture','source_color','hint_default_white'}
number=re.compile(r'[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fF]?')

def literal(path,kind,text):
    """The headless dummy renderer returns null even for initialized uniforms."""
    if kind=='sampler2D':
        check(not text,'SHADER_INITIALIZER',path,text)
        return None
    if kind=='bool':
        check(text in ('','true','false'),'SHADER_INITIALIZER',path,text)
        return text=='true'
    vector=kind in ('vec2','vec4','color')
    if vector:
        name='vec4' if kind=='color' else kind
        match=re.fullmatch(name+r'\s*\(([^()]*)\)',text) if text else None
        check(not text or match,'SHADER_INITIALIZER',path,text)
        parts=match[1].split(',') if match else ['0']
    else:parts=[text or '0']
    values=[]
    for part in parts:
        part=part.strip()
        check(number.fullmatch(part),'SHADER_INITIALIZER',path,text,'constant numeric literals required')
        x=float(part.rstrip('fF'))
        check(math.isfinite(x) and abs(x)<=3.40282346639e38,'SHADER_INITIALIZER',path,text)
        values.append(x)
    if vector:
        count=2 if kind=='vec2' else 4
        check(len(values) in (1,count),'SHADER_INITIALIZER',path,text)
        return {'k':{'color':'Color','vec4':'Vector4','vec2':'Vector2'}[kind],
                'v':values*count if len(values)==1 else values}
    if kind=='int':
        check(values[0].is_integer() and -2**31<=values[0]<2**31,'SHADER_INITIALIZER',path,text)
        return int(values[0])
    return values[0]


def sampler_calls(src,slots,expect):
    """Forward a texture's orientation through sampler arguments.

    A helper can read both a viewport and a distinct ordinary image.
    GLSL sampler2D cannot tell where its pixels came from. Thread one boolean
    per formal, including through nested calls, instead of flipping UV itself
    (which changes procedural UV calculations and textureSize semantics).
    """
    functions={}
    declarations={}
    samplers={'TEXTURE':'gmFlip'}
    samplers.update((s['name'],'gmOriginOf'+s['name']) for s in slots if s['type']=='sampler2D' and not s.get('screen'))
    for match in re.finditer(r'\b(\w+)\s+(\w+)\s*\(([^{}();]*)\)\s*\{',src):
        name=match[2]
        if name in ('if','while','switch','for'):continue
        params=match[3].split(',')
        indices={}
        for i,param in enumerate(params):
            if not re.search(r'\bsampler2D\b',param):continue
            formal=re.fullmatch(r'\s*(?:(?:in|const|highp|mediump|lowp)\s+)*sampler2D\s+(\w+)\s*',param)
            expect(formal,'unsupported sampler argument in '+name)
            indices[i]=formal[1]
            samplers[formal[1]]='gmOriginOf'+formal[1]
        if name in functions:
            expect(not indices and not functions[name],'overloaded sampler helper '+name)
        functions[name]=indices
        declarations[match.start(3)]=indices
    expect(len(re.findall(r'\bsampler2D\b',src))==sum(map(len,declarations.values())),
           'sampler locals and arrays')
    inserts=[]
    for match in re.finditer(r'\b(\w+)\s*\(',src):
        name=match[1]
        params=functions.get(name)
        if not params:continue
        start=match.end()
        if start in declarations:
            flags=['bool '+samplers[arg] for arg in params.values()]
        else:
            args=[]
            depth=0
            begin=start
            for pos in range(start,len(src)):
                c=src[pos]
                if depth==0 and c in ',)':
                    args.append(src[begin:pos].strip())
                    if c==')' or len(args)>max(params):break
                    begin=pos+1
                elif c in '([':depth+=1
                elif c in ')]':depth-=1
            expect(all(i<len(args) and args[i] in samplers for i in params),'unknown sampler argument to '+name)
            flags=[samplers[args[i]] for i in params]
        inserts.append((start,','.join(flags)+','))
    for pos,extra in reversed(inserts):src=src[:pos]+extra+src[pos:]
    def read(m):
        name=m[1]
        expect(name in samplers,'undeclared sampler '+name)
        return 'gmOriented('+name+','+samplers[name]+','
    src=re.sub(r'\btexture\s*\(\s*(\w+)\s*,',read,src)
    expect(not re.search(r'\btexture\s*\(',src),'texture needs a named sampler')
    return src


def lower(path,code,defaults):
    def expect(ok,what):
        check(ok,'SHADER_PROFILE',path,what,'supported subset is WebGL2 canvas_item with typed uniforms')
    src=re.sub(r'//[^\r\n]*|/\*.*?\*/',' ',code,flags=re.S)
    header=re.match(r'^\s*shader_type\s+canvas_item\s*;',src)
    expect(header,'shader_type canvas_item')
    src=src[header.end():]
    outside=re.search(r'#|\b(?:gm[A-Z]\w*|gl_\w+|global|instance|POINT_SIZE|POINT_COORD|'
                      r'INSTANCE_ID|INSTANCE_CUSTOM|VERTEX_ID|NORMAL\w*|CANVAS_MATRIX|'
                      r'SCREEN_MATRIX|AT_LIGHT_PASS|REGION_RECT|LIGHT_\w*|SPECULAR_\w*|SDF\w*|'
                      r'textureGrad|texelFetch|textureProj|textureGather|textureQueryLod)\b',src)
    if outside:expect(False,outside[0])
    expect(not re.search(r'\bvoid\s+light\s*\(',src),'light')
    mode=re.match(r'\s*render_mode\s+([^;]+);',src)
    modes={v.strip() for v in mode[1].split(',')} if mode else set()
    blends={'blend_mix','blend_add','blend_mul'}
    lighting={'unshaded','light_only'}
    expect(modes<=blends|lighting and len(modes&blends)<=1 and len(modes&lighting)<=1,'render_mode')
    if mode:src=src[mode.end():]
    src=re.sub(r'\bgroup_uniforms(?:\s+[\w.]+)?\s*;','',src)
    slots=[]
    types={}
    init={}
    header=[]
    screen=None
    def uniform(m):
        nonlocal screen
        glsl,name,annotations,text=m.groups()
        filters=re.sub(r'hint_range\s*\([^()]*\)','',annotations or '')
        flags={x.strip() for x in filters.split(',') if x.strip()}
        expect(not flags-hints,'uniform '+name+' '+','.join(sorted(flags-hints)))
        expect(name not in types and name!='sampler','reserved or repeated uniform '+name)
        kind='color' if 'source_color' in flags and glsl=='vec4' else glsl
        settings={'name':name,'type':kind}
        if glsl=='sampler2D':
            if 'hint_screen_texture' in flags:
                expect(not screen,'only one screen texture per program')
                screen=name
                settings['screen']=True
            if 'repeat_enable' in flags:settings['repeat']=True
            fs=[s[7:] for s in flags if s.startswith('filter_')]
            expect(len(fs)<=1,'texture filter')
            if fs:settings['filter']=fs[0]
            expect(screen==name or not any('mipmap' in s for s in fs),'mipmaps on an ordinary image')
        else:expect(flags<={'source_color'},'sampler flags on '+name)
        types[name]=kind
        slots.append(settings)
        header.append('uniform '+glsl+' '+name+';')
        if glsl=='sampler2D' and name!=screen:header.append('uniform bool gmOriginOf'+name+';')
        if name!=screen:
            v=defaults.get(name)
            init[name]=literal(path+'#'+name,kind,(text or '').strip()) if v is None else v
        return ''
    src=decl.sub(uniform,src)
    varyings=[]
    varying_re=re.compile(r'\bvarying\s+(?:(flat|smooth)\s+)?(float|int|uint|vec2|vec3|vec4|ivec2|ivec3|ivec4|mat2|mat3|mat4)\s+([A-Za-z_]\w*)\s*;')
    def collect_varying(m):
        interp,vtype,vname=m.groups()
        entry={'type':vtype,'name':vname}
        if interp:entry['interp']=interp
        varyings.append(entry)
        return ''
    src=varying_re.sub(collect_varying,src)
    expect(not re.search(r'\b(?:uniform|varying|shader_type|render_mode|group_uniforms)\b',src),'unsupported declaration')
    expect(set(defaults)==set(init),'uniform reflection differs from shader source')
    expect(sum(s['type']=='sampler2D' for s in slots)<=7,'more than seven additional samplers')
    # Godot accepts sampler as a formal argument. ESSL reserves that token.
    src=re.sub(r'\bsampler\b','gmUserSampler',src)
    if screen:
        src=re.sub(r'\btexture\s*\(\s*'+screen+r'\s*,','gmScreen('+screen+',',src)
        src=re.sub(r'\btextureLod\s*\(\s*'+screen+r'\s*,','gmScreenLod('+screen+',',src)
        expect(len(re.findall(r'\b'+screen+r'\b',src))==src.count('gmScreen(')+src.count('gmScreenLod('),
               'pass the screen sampler to texture or textureLod directly')
    expect(not re.search(r'\btextureLod\b',src),'textureLod requires a screen sampler')
    src=sampler_calls(src,slots,expect)
    stages={}
    for entry in ('vertex','fragment'):
        start=re.search(r'\bvoid\s+'+entry+r'\s*\(\s*\)\s*\{',src)
        if not start:continue
        depth=1
        for i in range(start.end(),len(src)):
            if src[i]=='{':depth+=1
            if src[i]=='}':depth-=1
            if not depth:break
        expect(not depth,'unclosed '+entry)
        stages[entry]=src[start.end():i].strip()
        src=src[:start.start()]+src[i+1:]
    expect(bool(stages),'missing canvas entry points')
    expect(not re.search(r'\b(?:void\s+(?:vertex|fragment|main)|(?:SCREEN_UV|COLOR|UV|VERTEX|FRAGCOORD))\b',src),
           'use stage inputs inside their entry point')
    expect(not re.search(r'\bgmScreen(?:Lod)?\(',stages.get('vertex','')),'vertex screen texture')
    program=dict(uniforms=slots,common='\n'.join(header)+'\n'+src.strip(),
                 vertex=stages.get('vertex',''),fragment=stages.get('fragment',''),
                 additive='blend_add' in modes)
    if 'blend_mul' in modes:program['multiply']=True
    if modes&lighting:program['lightMode']=1 if 'unshaded' in modes else 2
    if varyings:program['varyings']=varyings
    return program,init


def validate(path,spec,raw,reg):
    if spec['kind']=='Shader':
        program,initial=lower(path,spec['code'],spec['defaults'])
        spec['program']=program
        spec['initial']=initial
    else:
        shader=raw['catalog'].get(spec['shader'],{})
        check(shader.get('kind')=='Shader' and spec['shader'] in spec['dependencies'],'SHADER_RESOURCE',path,'shader')
        program=shader['program']
        initial=spec['parameters']
    kinds={f['name']:f['type'] for f in program['uniforms'] if not f.get('screen')}
    for key,value in initial.items():
        kind=kinds.get(key)
        valid=False
        if kind=='bool':valid=type(value) is bool
        elif kind=='int':valid=type(value) is int and -2**31<=value<2**31
        elif kind=='float':valid=type(value) in (float,int) and math.isfinite(value)
        elif kind=='sampler2D':
            valid=value is None or (isinstance(value,dict) and value.get('k')=='Texture2D' and
                                    value.get('path') in raw['textures'] and value['path'] in spec['dependencies'])
        elif isinstance(value,dict):
            valid=value.get('k')=={'color':'Color','vec4':'Vector4','vec2':'Vector2'}.get(kind)
        check(valid,'SHADER_PARAMETER',path,key,str(kind))


def material_keys(nodes,local_paths):
    """Resolve aliases before emitting any use, including earlier siblings.

    Godot reuses an existing local material for the first local override of
    its slot. Other references to that material see the override too. A
    later use of the same override takes the already remapped copy.
    """
    scopes={}
    aliases={}
    seen=set()
    for node in nodes:
        # A nested PackedScene starts a local scope even though its root is
        # owned by the parent. Ordinary owners inherit their scene's scope.
        path=node['path']
        scope=path if 'file' in node else scopes.get(node.get('owner'),'.')
        scopes[path]=scope
        previous={}
        for prop,value in node['props']:
            prior=previous.pop(prop,None)
            if not isinstance(value,dict) or value.get('path') not in local_paths:continue
            origin=value.get('override_scene')
            key=(scope,origin,value['path'])
            previous[prop]=key
            if origin and key not in seen:
                seen.add(key)
                if prior and prior!=key:aliases.setdefault(prior,key)
    def resolve(node_path,ref):
        key=(scopes[node_path],*ref)
        while key in aliases:key=aliases[key]
        return key
    return resolve


def factory(path,spec,imp,q):
    def variant(v):
        if not isinstance(v,dict):return q(v)
        if 'path' in v:return 'resources.load('+q(v['path'])+')'
        return 'new '+imp(v['k'])+'('+','.join(map(q,v['v']))+')'
    def table(params):
        return '['+','.join('['+q(name)+','+variant(val)+']' for name,val in sorted(params.items()))+']'
    if spec['kind']=='Shader':
        args=[q(path),q(spec['program']),table(spec['initial'])]
    else:
        args=[q(path),'resources.load('+q(spec['shader'])+')',table(spec['parameters'])]
    return 'new '+imp(spec['kind'])+'('+','.join(args)+')'
