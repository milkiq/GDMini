"""ES backend. Consumes schema 2 only. Does not read GDScript text, traces or fixtures."""
import json
from catalog import factory
from shaders import material_keys
from space_values import WIDTH as SPACE_WIDTH
def q(v):return json.dumps(v,ensure_ascii=False,separators=(',',':'),allow_nan=False)
def compile_js(ir):
    if ir['schema']!=2:raise ValueError('Unknown linked schema')
    runner='Game' if any(f['id']=='canvas' for f in ir['features']) else 'Simulation'
    imports={runner,'instantiate'};lines=[];constants={}
    packaged=ir['project_mode']
    manifest=ir.get('package_manifest')
    if any(f['id']=='packages' for f in ir['features']) and not manifest:
        raise ValueError('Package-enabled projects need distribution.arrange before JS emission')
    actions=any(f['id']=='actions' for f in ir['features'])
    def imp(key):
        imports.add(key)
        return key
    direct_textures={path:'tex'+str(i) for i,path in enumerate(sorted(ir['textures']))}
    def portable_texture(path,image):
        args=[q(path),q(image['asset']),q(image['width']),q(image['height']),q(image['portable'])]
        return 'new '+imp('PortableCompressedTexture2D')+'('+','.join(args)+')'
    shapes={r['id']:r for r in ir.get('rectangles',{}).values()}
    for scene in list(ir['templates'].values()) or [ir['scene']]:
        for n in scene['nodes']:
            for key,v in n['props']:
                if isinstance(v,dict) and v.get('k')=='RectangleShape2D':shapes[v['id']]=v
                if n['type']=='ResourcePreloader' and key=='resources':
                    for asset in v['v'][1]['v']:
                        if asset['k']=='RectangleShape2D':shapes[asset['id']]=asset
    random=any(f['id']=='random' for f in ir['features'])
    types_used=any(f['id'] in ('collection_types','variant_text','variant_binary','json_native') for f in ir['features'])
    resize_arrays=types_used or any(key.startswith('Array.resize@') for key in ir['bindings'])
    # Use the linker's finite resource graph. Do not scan strings in emitted
    # JS or treat user text as paths. Computed keys refer only to local constants.
    source_paths={}
    def resource_path(path):
        return source_paths[path] if path in source_paths else q(path)
    def resource_key(path):
        return '['+source_paths[path]+']' if path in source_paths else q(path)
    def path_table():
        from collections import Counter
        uses=Counter(ir['graph'].keys())
        for info in ir['graph'].values():
            for field in ('dependencies','preloads'):uses.update(info[field])
        uses.update(ir['aliases'].values())
        exposed=any(f['id']=='scripts' for f in ir['features'])
        for key in ir['scripts']:uses[key]+=3 if exposed else 1
        saved=0
        for key,n in sorted(uses.items()):
            if n<=1 or key not in ir['graph']:continue
            ref='fileTable['+str(len(source_paths))+']'
            # Include brackets on computed keys, commas and the table entry.
            gain=(n-1)*len(q(key).encode())-n*(len(ref)+2)-1
            if gain>0:
                saved+=gain
                source_paths[key]=ref
        if saved>32:lines.append('  const fileTable='+q(list(source_paths))+';')
        else:source_paths.clear()
    local_paths={path for path,spec in ir.get('catalog',{}).items() if spec.get('local')}
    def scene_val(val,local=None):
        if not isinstance(val,dict):return q(val)
        if 'packed' in val and val.get('k') in ('Array','Vector2[]'):
            from p6_script_collections import PACKED
            items='['+','.join(scene_val(x,local) for x in val['v'])+']'
            return imp('markPacked')+'('+items+','+str(PACKED[val['packed']].tag)+')'
        if val.get('k')=='Array':return '['+','.join(scene_val(x,local) for x in val['v'])+']'
        if val.get('k')=='Dictionary':return imp('dictionary')+'('+','.join(scene_val(x,local) for entry in val['v'] for x in entry)+')'
        if packaged and val.get('path') in ir.get('catalog',{}):
            path=val['path']
            load_expr='resources.load('+resource_path(path)+')'
            if path not in local_paths:return load_expr
            if local is None:return load_expr+'.duplicate()'
            return local((val.get('override_scene'),path))
        if val['k']=='Data':return 'packages.data('+q(val['asset'])+')' if 'asset' in val else q(val['v'])
        if val['k']=='PackageValue':
            return imp('decodePackageValue')+'(packages.data('+q(val['asset'])+'),'+q(val['index'])+')'
        if val['k']=='Libraries':
            return '['+','.join('['+q(name)+',resources.load('+resource_path(path)+')]' for name,path in val['v'])+']'
        if val['k']=='UiStyle':
            style=val['v']
            if 'richFontIndices' in style or 'labelFontIndices' in style:
                def rich_font(index):
                    if manifest:return 'packages.data('+q(ir['ui']['font_tables'][index])+')'
                    return 'uiFonts['+str(index)+']'
                if 'labelFontIndices' in style:
                    data={k:v for k,v in style.items() if k!='labelFontIndices'}
                    variants=','.join('['+q(path)+','+rich_font(idx)+']' for path,idx in style['labelFontIndices'])
                    return '{...'+q(data)+',font:'+rich_font(style['fontIndex'])+',labelFonts:['+variants+']}'
                data={k:v for k,v in style.items() if k!='richFontIndices'}
                variants=','.join(q(name)+':'+rich_font(idx) for name,idx in style['richFontIndices'].items())
                return '{...'+q(data)+',font:'+rich_font(style['fontIndex'])+',richFonts:{'+variants+'}}'
            if 'initialFontIndex' in style:
                def font_ref(key):
                    index=style[key]
                    if manifest:return 'packages.data('+q(ir['ui']['font_tables'][index])+')'
                    return 'uiFonts['+str(index)+']'
                return '{...'+q(style)+',font:'+font_ref('fontIndex')+',initialFont:'+font_ref('initialFontIndex')+'}'
            if manifest:
                if 'fontIndex' not in style:return q(style)
                key=ir['ui']['font_tables'][style['fontIndex']]
                return '{...'+q(style)+',font:packages.data('+q(key)+')}'
            return '{...'+q(style)+',font:uiFonts['+str(style.get('fontIndex',-1))+']}'
        if val['k'] in ('Rect2','Rect2i'):
            vector=imp('Vector2i' if val['k']=='Rect2i' else 'Vector2')
            return 'new '+imp(val['k'])+'('+','.join('new '+vector+'('+','.join(map(q,val['v'][i:i+2]))+')' for i in (0,2))+')'
        if packaged and val['k']=='RectangleShape2D' and 'path' in val:return 'resources.load('+resource_path(val['path'])+')'
        if val['k']=='RectangleShape2D':return 'shape'+str(val['id'])
        if packaged and val['k'] in ('PackedScene','Texture2D'):return 'resources.load('+resource_path(val['path'])+')'
        if val['k']=='Texture2D':return direct_textures[val['path']]
        if val['k']=='Vector2[]':return '['+','.join(map(scene_val,val['v']))+']'
        if val['k']=='Transform2D':return imp('Transform2D')+'.fromAffine('+q(val['v'])+')'
        if val['k'] in SPACE_WIDTH:
            ty=val['k']
            def number(x):
                return {'+inf':'(1/0)','-inf':'(-1/0)','nan':'(0/0)'}[x] if isinstance(x,str) else q(x)
            def v3(i):
                return 'new '+imp('Vector3')+'('+','.join(map(number,val['v'][i:i+3]))+')'
            if ty=='AABB':args=[v3(0),v3(3)]
            elif ty=='Plane':args=[v3(0),number(val['v'][3])]
            elif ty=='Projection':
                args=['new '+imp('Vector4')+'('+','.join(map(number,val['v'][i:i+4]))+')' for i in range(0,16,4)]
            elif ty=='Transform3D':args=[scene_val(dict(k='Basis',v=val['v'][:9])),v3(9)]
            else:args=[v3(0),v3(3),v3(6)]
            return 'new '+imp(ty)+'('+','.join(args)+')'
        if val['k'] not in ['Vector2','Vector2i','Vector3','Vector3i','Vector4','Vector4i','Quaternion','Color']:raise ValueError('Unsupported serialized value')
        return 'new '+imp(val['k'])+'('+','.join(map(q,val['v']))+')'
    def constructor(ty):
        if ty=='Object':return imp('GDObject')
        return classes[ty[7:]] if ty.startswith('script:') else imp(ty)
    def linked_classes(scripts,native=()):
        # A script's Symbol.hasInstance recognizes all of its native host
        # specializations. Name it once, independent of the scene count.
        refs=[classes[p] for p in scripts]
        return '['+','.join(refs+[constructor(t) for t in native])+']'
    def number_slot(v):
        if v['kind'] not in ('arg','register'):return None
        index=v['id']+(len(m['params']) if v['kind']=='register' else 0)
        if index in slots:return 'kinds['+str(index)+']'
    def arithmetic_kind(v):
        a,b=v['args'][:2]
        if 'float' in (a['type'],b['type']):return q('float')
        if a['type']=='int':return number_kind(b)
        if b['type']=='int':return number_kind(a)
        return imp('arithmeticKind')+'('+number_kind(a)+', '+number_kind(b)+')'
    def number_kind(v):
        ty=v.get('type')
        if ty in ('int','float'):return q(ty)
        if ty=='Variant' and v['kind'] in ('arg','register'):
            return number_slot(v) or 'undefined'
        helper=v.get('helper')
        if helper=='variantNegate':return number_kind(v['args'][0])
        if helper=='variantRemainder':return q('int')
        if helper in ('variantArithmetic','variantDivide','variantDivideInteger'):return arithmetic_kind(v)
        return 'undefined'
    def value_kind(v):
        return number_kind(v) if v.get('type')=='Variant' else q(v.get('type',''))
    def expr(v,kind_dst=None):
        k=v['kind'];ty=v.get('type')
        if k=='receiver':
            receivers=linked_classes(v.get('targets',()),v.get('native',()))
            return imp('scriptReceiver')+'('+expr(v['source'])+','+receivers+','+q(v['name'])+')'
        if k=='variant_field':
            receivers=linked_classes(v['targets'],v.get('native',()))
            methods=linked_classes(v['methods'])
            return imp('variantField')+'('+expr(v['source'])+','+q(v['name'])+','+receivers+','+methods+')'
        if k=='linked_field_set':
            clauses=[]
            for clause in v['clauses']:
                owners=linked_classes(clause['targets'],clause['native'])
                guard=clause['guard']
                if isinstance(guard,list):
                    check=linked_classes([t[7:] for t in guard if t.startswith('script:')],
                                         [t for t in guard if not t.startswith('script:')])
                else:check=q(guard)
                clauses.append('['+owners+','+check+']')
            return imp('setLinkedField')+'('+','.join([expr(v['source']),q(v['name']),expr(v['value']),
                q(v['dictionary']),'['+','.join(clauses)+']'])+')'
        if k=='nil':return imp('empty'+ty) if ty in ('Callable','Signal') else 'null'
        if k=='scoped_path':return 'resourceScope.require('+expr(v['source'])+')'
        if k=='scoped_method':return 'methodScope.'+v['action']+'('+', '.join(map(expr,v['args']))+')'
        if k=='script_reflection':return 'scriptReflection.'+v['action']+'('+', '.join(map(expr,v['args']))+')'
        if k=='script_class':return classes[v['path']]
        if k=='static_slot':return classes[v['path']]+'Slots['+str(v['index'])+']'
        if k=='new_native':
            if actions and ty.startswith('InputEvent'):return 'inputMap.attach(new '+imp(ty)+'())'
            if ty in ('ConfigFile','ZIPReader','ZIPPacker'):return 'new '+imp(ty)+'(userFiles)'
            if ty=='TranslationDomain':return 'new '+imp(ty)+'(scriptLocale)'
            if ty=='AudioStreamGenerator':return 'new '+imp(ty)+'(undefined,"",audioSource)'
            if ty=='AnimationNodeOneShot':return 'new '+imp(ty)+'("",undefined,random)'
            if ty=='AudioStreamRandomizer':return 'new '+imp(ty)+'(undefined,[],"",random)'
            if ty=='AudioStreamPlaylist':return 'new '+imp(ty)+'(undefined,[],"",random,audioSource)'
            if ty=='AnimatedTexture':return 'new '+imp(ty)+'("",textureClock)'
            if ty in ('HTTPClient','WebSocketPeer','WebSocketMultiplayerPeer','WebRTCPeerConnection'):
                return 'new '+imp(ty)+'(display?.network)'
            if ty=='Expression':return 'new '+imp(ty)+'(scriptReflection,methodScope)'
            if 'constructor_script' not in v:return 'new '+imp(ty)+'()'
            spec=ir['ui']['constructors'][v['constructor_script']][ty]
            style=scene_val({'k':'UiStyle','v':{k:v for k,v in spec.items() if k!='package'}})
            create='new '+imp(ty)+'('+style+')'
            if manifest and spec['package']!='main':
                create='packages.holdInstance('+create+','+q(spec['package'])+')'
            return create
        if k=='native_type':return constructor(v['name'])
        if k in ('fresh_properties','fresh_free'):
            values=[expr(v['source']),imp(v['owner'])]
            if k=='fresh_properties':values.append(q(v['rows']))
            return imp('defaultPropertyList' if k=='fresh_properties' else 'freePristine')+'('+','.join(values)+')'
        if k=='native_as':return imp('nativeAs')+'('+expr(v['source'])+', '+constructor(ty)+')'
        if k=='index':return imp('arrayAt')+'('+expr(v['base'])+','+expr(v['index'])+')'
        if k=='array':
            items='['+', '.join(map(expr,v['args']))+']'
            if 'packed_kind' in v:return imp('markPacked')+'('+items+','+str(v['packed_kind'])+')'
            if resize_arrays and ty.startswith('Array['):return imp('typedArray')+'('+items+', '+q(ty[6:-1])+')'
            return items
        if k=='constant_array':return 'Object.freeze('+q(v['items'])+')'
        if k=='constant_collection':
            items=', '.join(map(expr,v['args']))
            value='Object.freeze(['+items+'])' if ty=='Array' else imp('constantDictionary')+'('+items+')'
            if 'pool_id' not in v:return value
            key=tuple(v['pool_id'])
            slot='scriptConstants['+str(constants.setdefault(key,len(constants)))+']'
            return '('+slot+'??('+slot+'='+value+'))'
        if k=='object_array':return imp('checkedObjects')+'('+expr(v['source'])+','+constructor(v['element'])+')'
        if k=='value_cast':return imp('checkedValue')+'('+expr(v['source'])+','+constructor(ty)+')'
        if k=='dictionary':
            value=imp('dictionary')+'('+', '.join(map(expr,v['args']))+')'
            if types_used and ty.startswith('Dictionary['):return imp('tagCollection')+'('+value+','+q(ty)+')'
            return value
        if k in ('collection','static_builtin') or k=='call' and 'helper' in v:
            helper=v['helper']
            args=[expr(v['base'])] if k=='call' else []
            args.extend(map(expr,v['args']))
            if helper in ('keyScript','valueScript','keyClassName','valueClassName') and any(f['id']=='scripts' for f in ir['features']):
                args.append('scriptRefs')
            if 'instance_scope' in services_used and helper in ('callableObjectId','signalObjectId'):
                args.append('instances')
            if helper=='byteEncodeVar':
                if len(args)==3:args.append('false')
                args.append(value_kind(v['args'][1]))
            if helper in ('variantDivide','variantDivideInteger','variantRemainder') or (
                    helper=='variantArithmetic' and v['args'][2]['value']=='/'):
                args.append(arithmetic_kind(v))
            if helper in ('arrayShuffle','arrayPickRandom','variantShuffle','variantPickRandom'):
                args.append('random')
            if helper=='arrayResize' and v['base']['type'].startswith('Array['):
                args.append(q(v['base']['type'][6:-1]))
            call=imp(helper)+'('+', '.join(args)+')'
            if resize_arrays and helper in ('dictionaryKeys','dictionaryValues') and ty.startswith('Array['):
                return imp('typedArray')+'('+call+', '+q(ty[6:-1])+')'
            return call
        if k=='resource':return 'resources.load('+resource_path(v['path'])+')'
        if k=='script_ref':return 'scriptRefs['+resource_path(v['path'])+']'
        if k=='project_class':return 'resolveClass('+expr(v['source'])+')'
        if k=='singleton' and v['name']=='NavigationServer2D':return 'scriptNavigation'
        if k=='singleton' and v['name'] in ('PhysicsServer2D','Geometry2D'):return imp(v['name'])
        if k=='singleton' and v['name']=='AudioServer':return 'scriptAudio'
        if k=='singleton':return {'Input':'input','InputMap':'inputMap','ClassDB':'classDB','Performance':'scriptPerformance','ResourceLoader':'resources','ResourceSaver':'saveResources','ResourceUID':'resources.uid',
                                  'Engine':'scriptEngine','Time':'scriptClock','Marshalls':'marshalls','ProjectSettings':'scriptSettings',
                                  'DisplayServer':'scriptDisplay','TranslationServer':'scriptLocale','OS':'scriptOS'}[v['name']]
        if k=='autoload':return 'project.singleton('+q(v['name'])+')'
        if k=='super':return 'super'
        if k=='field':
            slot=storage.get(v['name'])
            return 'this['+slot+']' if slot else 'this.'+v['name']
        if k=='arg':return 'arg'+str(v['id'])
        if k=='self':return 'this'
        if k=='register':return 'r'+str(v['id'])
        if k=='literal':return scene_val({'k':ty,'v':v['value']}) if ty in (*SPACE_WIDTH,'Vector2','Vector2i','Vector3','Vector3i','Vector4','Vector4i','Quaternion','Transform2D','Rect2','Rect2i','Color') else q(v['value'])
        if k=='special_number':
            fixed={'+inf':'(1/0)','-inf':'(-1/0)','nan':'(0/0)'}
            pieces=[fixed[x] if type(x)==str else q(x) for x in v['parts']]
            return pieces[0] if ty=='float' else 'new '+imp(ty)+'('+','.join(pieces)+')'
        if k=='construct':
            args=list(map(expr,v['args']))
            if ty in ('Vector2','Vector2i') and len(args)==1:
                args=[args[0]+'.x',args[0]+'.y']
            if ty in ('Vector4','Vector4i','Quaternion') and len(args)==1:
                args=[args[0]+'.'+ch for ch in 'xyzw']
            if ty in ('Vector3','Vector3i') and len(args)==1:args=[args[0]+'.'+ch for ch in 'xyz']
            if ty in ('Rect2','Rect2i') and len(args)==4:
                vector=imp('Vector2i' if ty=='Rect2i' else 'Vector2')
                args=['new '+vector+'('+','.join(args[i:i+2])+')' for i in (0,2)]
            if ty in (*SPACE_WIDTH,'Vector2','Vector2i','Vector3','Vector3i','Vector4','Vector4i','Quaternion','Transform2D','Rect2','Rect2i','Color'):return 'new '+imp(ty)+'('+','.join(args)+')'
            return {'String':'""','float':'0','int':'0','bool':'false','RID':'null'}[ty]
        if k=='component':
            base=expr(v['base'])
            val=expr(v['value'])
            if ty=='Transform2D':return base+'.with'+v['name'].capitalize()+'('+val+')'
            fields='rgba' if ty=='Color' else 'xyzw' if ty in ('Vector4','Vector4i','Quaternion') else 'xyz' if ty in ('Vector3','Vector3i') else 'xy'
            return 'new '+imp(ty)+'('+', '.join(val if c==v['name'] else base+'.'+c for c in fields)+')'
        if k=='utility':
            name=v['name']
            args=list(map(expr,v['args']))
            if name in ('instance_from_id','is_instance_id_valid'):
                return 'instances.'+name+'('+args[0]+')'
            if name=='typeof':
                item=v['args'][0]
                tag=number_kind(item) if item['type']=='Variant' else q(item['type'])
                return imp('gdType')+'('+args[0]+','+tag+')'
            logs=('print','printerr','push_warning','push_error','prints','print_rich','print_verbose','printraw','printt')
            if name in logs:
                level={'printerr':'error','push_error':'error','push_warning':'warn'}.get(name,'log')
                if name in ('push_warning','push_error'):
                    idx=len(push_sites);push_sites.append(idx)
                    args.insert(0,f"text=>{{if(typeof console==='undefined'||!console.{level})throw Error(text);const n=(pushCounts[{idx}]=(pushCounts[{idx}]??0)+1);if((n&(n-1))===0)console.{level}(text)}}")
                else:
                    args.insert(0,"text=>{if(typeof console==='undefined'||!console."+level+")throw Error(text);console."+level+"(text)}")
            if name=='str' or name in logs:
                offset=0 if name=='str' else 1
                for n,item in enumerate(v['args']):
                    if item['type']=='float':
                        args[n+offset]=imp('formatReal')+'('+args[n+offset]+')'
            if name in ('var_to_str','var_to_bytes','type_convert','hash'):args.append(value_kind(v['args'][0]))
            if name=='is_same':args.extend(value_kind(item) for item in v['args'])
            if name in ('randf_range','randfn','randomize'):args.insert(0,'random')
            if name=='wrap':name='wrapi' if ty=='int' else 'wrapf'
            fn='random.'+name if name in ('randf','randi','randi_range','seed') else imp(name)
            return fn+'('+', '.join(args)+')'
        if k in ('method','static_method'):
            if k=='static_method':
                value=classes[v['path']]+'.'+v['callable_name']
                if 'callable_info' in services_used:
                    value=imp('nameCallable')+'('+value+','+q(v['callable_name'])+')'
            else:
                owner=expr(v['receiver']) if 'receiver' in v else 'this'
                value=imp('methodCallable')+'('+owner+', '+q(v['method_name'] if 'method_name' in v else v['callable_name'])+')'
            if k=='static_method' or 'callable_min_params' in v:
                total=len(v['callable_params'])
                value=imp('callableSignature')+'('+value+','+str(total)+','+str(v.get('callable_min_params',total))+')'
            return value
        if k=='await':return '(yield '+expr(v['source'])+')'
        if k=='lambda':
            owner='this' if v['use_self'] else 'null'
            fn=('this' if v['use_self'] else cls)+'.#lambda'+str(v['id'])
            value=imp('gdLambda')+'('+', '.join([owner,fn,*map(expr,v['captures'])])+')'
            if 'callable_info' in services_used:
                return imp('nameCallable')+'('+value+','+q(v['lambda_name'])+')'
            return value
        if k=='unary':return ('!' if v['operator']=='not' else '-')+'('+expr(v['source'])+')'
        if k=='is':return expr(v['source'])+' instanceof '+constructor(v['test'])
        if k=='class_test':
            native=v['native']
            test=imp('GDObject' if native=='Object' else native) if native else 'null'
            overrides='['+','.join(classes[p] for p in v['overrides'])+']'
            return imp('scriptIsClass')+'('+','.join((expr(v['source']),q(v['name']),test,overrides))+')'
        if k=='binary':
            a,b=expr(v['left']),expr(v['right']);op=v['operator']
            if v['left']['type']=='Transform2D' and op=='*':return a+'.times('+b+')'
            if op in ('==','!=') and v['left']['type'] in (*SPACE_WIDTH,'Vector2','Vector2i','Vector3','Vector3i','Vector4','Vector4i','Quaternion','Transform2D','Rect2','Rect2i','Color'):
                return ('!' if op=='!=' else '')+a+'.equals('+b+')'
            if v['right']['type'] in ('Vector2','Vector2i') and op=='*':a,b=b,a
            if ty in ('Vector2','Vector2i'):
                if ty=='Vector2' and 'Vector2i' in (v['left']['type'],v['right']['type']):
                    a='new '+imp('Vector2')+'('+a+'.x,'+a+'.y)'
                return a+'.'+{'+':'plus','-':'minus','*':'times'}[op]+'('+b+')'
            js='('+a+' '+{'==':'===','!=':'!=='}.get(op,op)+' '+b+')'
            if op in ['+','-','*','/','%'] and v['left']['type']==v['right']['type']=='int':
                if op=='/':js='Math.trunc('+js+')'
                return imp('safeInteger')+'('+js+')'
            return js
        if k=='convert':
            src=expr(v['source'])
            if ty=='int':return '('+imp('safeInteger')+'(Math.trunc('+src+')) || 0)'
            if ty=='float':return 'Number('+src+')'
            return imp('checkedCast')+'('+src+', '+constructor(ty)+')'
        if k=='call' and v.get('user_signal'):
            args = [expr(v['base']), q(v['name']), *map(expr,v['args'])]
            return imp('userSignalCall')+'('+','.join(args)+')'
        if k=='call' and 'instance_scope' in services_used and v['link'].split('@')[0]=='Object.get_instance_id':
            return 'instances.remember('+expr(v['base'])+')'
        if k=='call' and 'accessor' in v:
            prop=v['accessor']
            target='this.'+prop['name']
            return target if prop['mode']=='get' else '('+target+' = '+expr(v['args'][0])+')'
        if k=='call' and v['link'].startswith('Callable.'):
            fn={'call':'gdCall','callv':'gdCallv','call_deferred':'gdCallDeferred','bind':'gdBind','unbind':'gdUnbind',
                'is_valid':'callableValid','get_argument_count':'gdCount'}[v['name']]
            args=[expr(v['base']),*map(expr,v['args'])]
            if v['name']=='call_deferred':args.insert(0,'this')
            call=imp(fn)+'('+', '.join(args)+')'
            return imp('immediateCallResult')+'('+call+')' if v.get('immediate_result') else call
        if k=='call' and v['link'].startswith(('PackedVector2Array.size@','PackedVector2Array.is_empty@','RID.is_valid@','RID.get_id@')):
            fn={'size':'arraySize','is_empty':'arrayEmpty','is_valid':'ridValid','get_id':'ridId'}[v['name']]
            return imp(fn)+'('+expr(v['base'])+')'
        if k=='call' and v['link'].startswith(('String.to_lower@','Array.size@')):
            fn='stringLower' if v['name']=='to_lower' else 'arraySize'
            return imp(fn)+'('+expr(v['base'])+')'
        if k=='call':
            arguments=[expr(item) for item in v['args']]
            if v['link'].split('@')[0] in ('Object.tr','Object.tr_n','Node.atr'):
                # Initializers and detached objects also use this game's catalog.
                count=4 if v['name']=='tr_n' else 2
                arguments+=['undefined']*(count-len(arguments))+['scriptLocale']
            if 'number_arity' in v:
                # Pad omitted optionals. The extra argument never changes the
                # method's declared arity or the values seen by game code.
                arguments.extend(['undefined']*(v['number_arity']-len(arguments)))
                kinds='['+', '.join(map(number_kind,v['args']))+']'
                arguments.append(kind_dst+' = '+kinds if kind_dst else kinds)
            if v['link'].split('@')[0] in ('JSON.stringify','JSON.from_native'):
                defaults=['false'] if v['name']=='from_native' else ['""','true','false']
                arguments+=defaults[len(arguments)-1:]
                arguments.append(value_kind(v['args'][0]))
            if v['link'].split('@')[0] in ('FileAccess.store_var','PacketPeer.put_var','Marshalls.variant_to_base64'):
                if len(arguments)==1:arguments.append('false')
                arguments.append(value_kind(v['args'][0]))
            if v.get('integral'):arguments.append('true')
            if v.get('typed_packed'):arguments.extend(('false','true'))
            if v['link'].split('@')[0]=='Tween.tween_property':
                return imp('linkedTweenProperty')+'('+', '.join([expr(v['base']),*arguments])+')'
            if v.get('resource_scope'):arguments.append('resourceScope')
            project_open=user_storage and v.get('data_files') and v['name']=='open'
            if v.get('data_files') and not project_open:arguments.append('dataFiles')
            if 'directory' in v:
                arguments+=['-1']*(v['directory']-len(arguments))
                arguments.append('userFiles')
            if 'temporary' in v:
                arguments+=['undefined']*(v['temporary']-len(arguments))
                arguments.append('userFiles')
            if v.get('temporary_path'):
                arguments[0]='userFiles.checkedSavePath('+arguments[0]+')'
            if v.get('dynamic_file') or v.get('declared_config'):arguments.append('true')
            if v['link'].startswith('FileAccess.open_compressed@'):
                if len(arguments)==2:arguments.append('0')
                arguments.append('userFiles')
            if v.get('linked_data'):arguments.append(imp('linkedData'))
            if 'node_issue' in v:
                arguments.append('detail=>reportScriptError({...'+q(v['node_issue'])+',detail})')
            call=('userFiles' if v.get('user_file') else expr(v['base']))+'.'+v['name']+'('+', '.join(arguments)+')'
            if project_open:call='userFiles.openProject('+', '.join(arguments)+')'
            if 'path_issue' in v:
                call='scriptGetNode('+expr(v['base'])+', '+expr(v['args'][0])+', '+q(v['path_issue'])+')'
            if 'node_type' in v:return imp('checkedCast')+'('+call+', '+constructor(v['node_type'])+')'
            return call
        if k=='get':return expr(v['base'])+'.'+v['name']
        raise ValueError('Unknown expression '+k)
    def statements(items,space='    '):
        last=-1
        for item in items:
            kind=item['op']
            if item['line']!=last:
                last=item['line'];lines.append(space+'// gd '+str(last))
            if kind=='default':
                lines.append(space+'if ('+expr(item['arg'])+' === undefined) {')
                statements(item['body'],space+'  ')
                lines.append(space+'}')
            elif kind=='unavailable_field':
                failure='throw Error('+q('PROFILE_FIELD: '+item['field']+' has no 2D storage at '+item['where'])+');'
                lines.append(space+'Object.defineProperty(this, '+q(item['field'])+
                             ', { get(){'+failure+'}, set(value){'+failure+'} });')
            elif kind=='profile_guard':
                lines.append(space+'if ('+expr(item['condition'])+' !== '+q(item['expected'])+') throw Error('+
                             q('PROFILE_GUARD: runtime branch differs from verified export at '+item['where'])+');')
            elif kind=='if':
                lines.append(space+'if ('+expr(item['condition'])+') {')
                statements(item['yes'],space+'  ')
                if item['no']:
                    lines.append(space+'} else {')
                    statements(item['no'],space+'  ')
                lines.append(space+'}')
            elif kind=='for':
                src=item['source'];dst=expr(item['variable'])
                if item['is_range'] or item['source_type']=='int':
                    start,stop,step=map(expr,src) if item['is_range'] else ('0',expr(src),'1')
                    integer=imp('safeInteger')
                    # Separate the cursor from the user variable. Never allocate
                    # a range array or re-evaluate a bound on each iteration.
                    lines.append(space+f'for (let i={integer}({start}), stop={integer}({stop}), step={integer}({step}); step>0 ? i<stop : step<0 && i>stop; i={integer}(i+step)) {{')
                    lines.append(space+'  '+dst+' = i;')
                else:
                    lines.append(space+'for ('+dst+' of '+expr(src)+') {')
                    if item.get('convert'):lines.append(space+'  '+dst+' = '+imp(item['convert'])+'('+dst+');')
                    if item.get('cast'):lines.append(space+'  '+dst+' = '+imp('checkedCast')+'('+dst+','+constructor(item['cast'])+');')
                slot=number_slot(item['variable'])
                if slot:
                    ty='int' if item['source_type']=='int' else item['iterator']
                    tag=q(ty) if ty in ('int','float') else 'undefined'
                    lines.append(space+'  '+slot+' = '+tag+';')
                statements(item['body'],space+'  ')
                lines.append(space+'}')
            elif kind=='while':
                lines.append(space+'while (true) {')
                statements(item['test'],space+'  ')
                lines.append(space+'  if (!('+expr(item['condition'])+')) break;')
                statements(item['body'],space+'  ')
                lines.append(space+'}')
            elif kind in ('break','continue'):lines.append(space+kind+';')
            elif kind=='return':
                if m.get('tag_return'):
                    tag=q(m['number_result']) if 'number_result' in m else number_kind(item['value'])
                    lines.append(space+'kinds.result = '+tag+';')
                lines.append(space+'return '+expr(item['value'])+';')
            elif kind=='guard_receiver':
                lines.append(space+'if ('+expr(item['receiver'])+'===null) { reportScriptError('+q(item['issue'])+'); return null; }')
            elif kind=='store':
                value=item['expr']
                slot=number_slot(item['dst'])
                rhs=expr(value,slot)
                dst=item['dst']
                if dst['kind']=='register' and dst['id'] in m.get('temporary_locals',()):
                    rhs='tempScope.set('+str(dst['id'])+', '+rhs+')'
                lines.append(space+expr(dst)+' = '+rhs+';')
                if slot:
                    tag=slot+'.result' if 'number_arity' in value else number_kind(value)
                    lines.append(space+slot+' = '+tag+';')
            elif kind=='do':lines.append(space+expr(item['expr'])+';')
            elif kind=='set':lines.append(space+expr(item['base'])+'.'+item['name']+' = '+expr(item['value'])+';')
            else:raise ValueError('Unknown statement '+kind)
    scripts=[]
    classes={}
    cfg=ir['project']
    lines.append('export const config = '+q(cfg)+';')
    assets=sorted({t['asset'] for p,t in ir['textures'].items() if ir['graph'][p]['startup']}|set(ir.get('ui',{}).get('images',())))
    if ir.get('ui') and not manifest:lines.append('const uiFonts='+q(ir['ui']['fonts'])+';')
    audio_files=sorted({s['asset'] for s in ir.get('catalog',{}).values()
                        if s['kind'] in ('AudioStreamWAV','AudioStreamMP3','AudioStreamOggVorbis')})
    if manifest:
        lines.append('export const packageManifest = '+q(manifest)+';')
        main=manifest['packages']['main']['assets']
        assets=[key for key in main if manifest['assets'][key]['kind']=='image']
        audio_files=[key for key in main if manifest['assets'][key]['kind']=='audio']
    lines.append('export const assets = '+q(assets)+';')
    lines.append('export const audioAssets = '+q(audio_files)+';')
    # Services captured by script classes are scoped to this invocation.
    # Input-only games have no catalog or scene switching code.
    if actions and not packaged:lines.append('const controls=new WeakMap();')
    services_used={f['id'] for f in ir['features']} & {'engine_state','script_time','callable_info','instance_scope','project_settings','display_server','translation','marshalls','performance','http','websocket','webrtc','audio_server','midi_devices'}
    display_server='display_server' in services_used
    animated_textures=any(f['id']=='animated_texture' for f in ir['features'])
    if animated_textures and not packaged:lines.append('const textureClocks=new WeakMap();')
    if display_server and not packaged:lines.append('const viewports=new WeakMap();')
    if 'audio_server' in services_used and not packaged:lines.append('const mixers=new WeakMap();')
    if 'translation' in services_used and not packaged:lines.append('const locales=new WeakMap();')
    if 'instance_scope' in services_used and not packaged:lines.append('const scopes=new WeakMap();')
    if 'engine_state' in services_used and not packaged:lines.append('const timings=new WeakMap();')
    diagnostics=ir.get('script_diagnostics') or any(f['id']=='script_diagnostics' for f in ir['features'])
    user_storage=any(f['id']=='user_storage' for f in ir['features'])
    scoped=packaged or actions or random or services_used or animated_textures or diagnostics or user_storage or 'dynamic_methods' in ir or 'script_reflection' in ir
    session=',packages' if manifest else ''
    if scoped:lines.append('export function instantiateScene(readImage,display,audio'+session+'){')
    if packaged:path_table()
    if diagnostics:
        # A failing script can be called by every moving body on every tick.
        # Keep explicit observers lossless. The fallback console reports the
        # first call and powers of two per compiled site, scoped to this game.
        # Dynamic error text (including user-supplied paths) is not a map key.
        lines.extend(['  const scriptCounts=display?.onScriptError?null:new Map();',
                      '  const reportScriptError=display?.onScriptError?.bind(display)??(issue=>{',
                      '    if(typeof console==="undefined"||typeof console.error!=="function")throw Error(JSON.stringify(issue));',
                      '    const key=JSON.stringify([issue.script,issue.method,issue.line,issue.member,issue.code]);',
                      '    const n=(scriptCounts.get(key)??0)+1;',
                      '    scriptCounts.set(key,n);',
                      '    if((n & (n-1))===0)console.error(n===1?issue:{...issue,occurrences:n});',
                      '  });'])
    if manifest:lines.append('  if(!packages?.ready()) throw Error("Start this package manager before scene instantiation");')
    if any(f['id']=='diagnostic_paths' for f in ir['features']):
        lines.extend(['  function scriptGetNode(node,path,issue){',
                      '    const result=node.get_node_or_null(path);',
                      '    if(result===null) reportScriptError(issue);',
                      '    return result;',
                      '  }'])
    if random:lines.append('  const random=new '+imp('RandomStream')+'(config.seed);')
    if animated_textures:lines.append('  const textureClock=new '+imp('TextureClock')+'();')
    if 'instance_scope' in services_used:lines.append('  const instances=new '+imp('InstanceScope')+'();')
    if 'script_time' in services_used:lines.append('  const scriptClock=new '+imp('Time')+'(display?.now?.bind(display));')
    if 'audio_server' in services_used:lines.append('  const scriptAudio=new '+imp('AudioServer')+'(config.audio_buses,audio);')
    if any(f['id']=='audio' for f in ir['features']):
        lines.append('  const audioSource='+('scriptAudio' if 'audio_server' in services_used else 'audio')+';')
    if 'classDB' in ir:lines.append('  const classDB=new '+imp('ClassDB')+'('+q(ir['classDB'])+');')
    if 'marshalls' in services_used:lines.append('  const marshalls=new '+imp('Marshalls')+'();')
    if user_storage or any(k.startswith('FileAccess.') for k in ir['bindings']):
        lines.append('  const dataFiles='+q(ir.get('data_files',{}))+';')
    if user_storage:
        lines.append('  const userFiles=new '+imp('UserFiles')+'(display?.storage,config.storage_namespace??config.entry,dataFiles);')
    if 'engine_state' in services_used:
        version=',config.engine_version' if 'engine_version' in cfg else ''
        lines.append('  const scriptEngine=new '+imp('Engine')+'(config.physics_interpolation?0:config.jitter'+version+');')
        if any(k.startswith('OS.') for k in ir['bindings']):
            midi=',undefined,display?.midi' if 'midi_devices' in services_used else ''
            lines.append('  const scriptOS=new '+imp('OS')+'(display?.platformFeatures,display?.locale'+midi+');')
    if 'project_settings' in services_used:lines.append('  const scriptSettings=new '+imp('ProjectSettings')+'(config,display?.platformFeatures);')
    if 'performance' in services_used:
        lines.append('  const scriptPerformance=new '+imp('Performance')+'(()=>scriptEngine.get_frames_per_second(),'+
                     '()=>scriptEngine.get_main_loop()?.get_node_count()??0,()=>scriptClock.get_ticks_usec(),'+
                     '()=>audio?.outputLatency?.()??0);')
    if 'translation' in services_used:lines.append('  const scriptLocale=new '+imp('TranslationServer')+'(config.locale_test??display?.locale,config.locale_fallback,config.translations,config.pseudolocalization);')
    if runner=='Game':
        viewport='new '+imp('Viewport2D')+'(display?.width??config.width,display?.height??config.height,config.sampling,config.snap,display)'
        if cfg.get('texture_repeat'):
            viewport='Object.assign('+viewport+',{defaultTextureRepeat:config.texture_repeat})'
        if display_server:
            lines.append('  const scriptViewport='+viewport+';')
            lines.append('  const scriptDisplay=new '+imp('DisplayServer')+'(scriptViewport);')
    def visit(path):
        if path in classes:return
        script=ir['scripts'][path]
        if 'parent' in script:visit(script['parent'])
        classes[path]='Script'+str(len(classes))
    for path in sorted(ir['scripts']):visit(path)
    # A script declared on Node can be attached to Node2D, Control etc. Build
    # a mixin only for scripts that actually need an alternate native base.
    # Ancestors keep their own script brand across all generated constructors.
    variants={}
    for scene in list(ir['templates'].values()) or [ir['scene']]:
        for n in scene['nodes']:
            path=n.get('script')
            if not path or ir['scripts'][path]['base']==n['type']:continue
            while path:
                variants.setdefault(path,set()).add(n['type'])
                path=ir['scripts'][path].get('parent')
    variants={p:{ty:classes[p]+'Native'+str(i) for i,ty in enumerate(sorted(types))}
              for p,types in variants.items()}
    backing={}
    constant_slot=len(lines)
    static_initializers=[]
    push_sites=[]
    push_slot=len(lines)
    for path,cls in classes.items():
        script=ir['scripts'][path]
        base=classes[script['parent']] if 'parent' in script else constructor(script['base'])
        scripts.append(resource_key(path)+':'+cls)
        if any(m['name']=='@static_initializer' for m in script['functions']) or script.get('static_vars'):
            count=len(script.get('static_vars',()))
            slots='Array('+str(count)+').fill(null)' if count else '[]'
            lines.append('const '+cls+'Slots='+slots+', '+cls+'Init=Symbol();')
            if any(m['name']=='@static_initializer' for m in script['functions']):
                static_initializers.append('  '+cls+'['+cls+'Init]();')
        # Member addresses in a compiler trace bypass accessors, including
        # during initialization. External property access must use them.
        storage=backing[path]=dict(backing.get(script.get('parent'),{}))
        named_accessors=script.get('accessors',{})
        accessors={field:set(modes) for field,modes in named_accessors.items()}
        for method in script['functions']:
            if 'accessor' in method:
                prop=method['accessor']
                accessors.setdefault(prop['name'],set()).add(prop['mode'])
        for key in sorted(accessors):
            if key not in storage:
                storage[key]=cls+'Slot'+str(len(storage))
                lines.append('const '+storage[key]+' = Symbol();')
        lines.append('// '+q(path).replace('\u2028',' ').replace('\u2029',' '))
        if path in variants:
            tag=cls+'Brand'
            lines.extend(['const '+tag+' = Symbol();','const make'+cls+' = Base => class '+cls+' extends Base {',
                '  get ['+tag+'](){return true}',
                '  static [Symbol.hasInstance](value){return this==='+cls+' ? value?.['+tag+']===true : Function.prototype[Symbol.hasInstance].call(this,value)}'])
        else:lines.append('class '+cls+' extends '+base+' {')
        for key,modes in sorted(accessors.items()):
            slot='this['+storage[key]+']'
            if 'get' not in modes:lines.append('  get '+key+'() { return '+slot+'; }')
            if 'set' not in modes:lines.append('  set '+key+'(value) { '+slot+' = value; }')
            for mode,target in sorted(named_accessors.get(key,{}).items()):
                args='' if mode=='get' else 'value'
                body=('return this.'+target+'('+args+');' if target else
                      'throw Error('+q('PROFILE_ACCESSOR: '+mode+' '+key+' was not linked at '+path)+');')
                lines.append('  '+mode+' '+key+'('+args+') { '+body+' }')
        for index,m in enumerate(script['functions']):
            name=m['name'];param=', '.join('arg'+str(k) for k in range(len(m['params'])))
            slots=m.get('number_slots',())
            arguments=param
            if m.get('number_context'):
                arguments+=(', ' if param else '')+'kinds'
                param=arguments+'=[]'
            label='constructor' if name=='@implicit_new' else '['+imp('beforeReady')+']' if name=='@implicit_ready' else name
            # Private methods isolate same-name lambdas across inherited scripts.
            # A no-self closure must remain valid after the declaring node dies.
            static=m.get('static') or 'lambda' in m and not m['lambda']['use_self']
            if m.get('static'):
                label='static '+('['+cls+'Init]' if name=='@static_initializer' else name)
            if 'lambda' in m:label=('static ' if static else '')+'#lambda'+str(m['lambda']['id'])
            if 'accessor' in m:label=m['accessor']['mode']+' '+m['accessor']['name']
            if name=='@implicit_new' and script['base'] in ('Resource','RichTextEffect'):param='resourcePath=""'
            if name=='@implicit_new' and script.get('initializer_args'):param='...initArgs'
            lines.append('  '+label+'('+param+') {')
            if m.get('coroutine'):
                body='#resume'+str(index)
                owner='null' if static else 'this'
                receiver=cls if static else 'this'
                lines.append('    return '+imp('gdStart')+'('+owner+', '+receiver+'.'+body+'('+arguments+'));')
                lines.append('  }')
                lines.append('  '+('static ' if static else '')+'*'+body+'('+param+') {')
            if name=='@implicit_new':
                lines.append('    super(resourcePath);' if script['base'] in ('Resource','RichTextEffect') else '    super();')
                inherited=set()
                anc=script.get('parent')
                while anc:
                    inherited.update(ir['scripts'][anc].get('fields',()))
                    anc=ir['scripts'][anc].get('parent')
                for field in script.get('fields',()):
                    if field in inherited:continue
                    slot='this['+storage[field]+']' if field in storage else 'this.'+field
                    lines.append('    '+slot+' = null;')
                for sig in sorted(script.get('signals',{})):
                    lines.append('    this.'+sig+' = new '+imp('Signal')+'(this);')
            if name=='@implicit_ready':lines.append('    super[beforeReady]();')
            if (slots or m.get('tag_return')) and not m.get('number_context'):lines.append('    const kinds = [];')
            if m['registers']:lines.append('    let '+', '.join('r'+str(k) for k in range(m['registers']))+';')
            if m.get('temporary_locals'):
                lines.append('    const tempScope = new '+imp('TemporaryScope')+'();')
                lines.append('    try {')
                statements(m['body'],'      ')
                lines.append('    } finally { tempScope.close(); }')
            else:statements(m['body'])
            if name=='@implicit_new' and script['constructor']:
                init_args='...initArgs' if script.get('initializer_args') else ''
                lines.append('    if (new.target === '+cls+') this._init('+init_args+');')
            lines.append('  }')
        if path in variants:
            lines.extend(['};','const '+cls+' = make'+cls+'('+base+');'])
            for ty,variant in variants[path].items():
                parent=variants[script['parent']][ty] if 'parent' in script else imp(ty)
                lines.append('const '+variant+' = make'+cls+'('+parent+');')
                scripts.append(q(path+'#'+ty)+':'+variant)
        else:lines.append('}')
        if 'rpc' in script or 'sync_fields' in script:
            from rpc_bindings import registration
            for target in [cls,*variants.get(path,{}).values()]:
                lines.extend(registration(script,target+'.prototype',imp,q))
        if 'memberInfo' in script:
            for target in [cls,*variants.get(path,{}).values()]:
                lines.append(imp('registerMemberInfo')+'('+target+'.prototype,'+q(script['memberInfo'])+');')
        if any(f['id']=='group_actions' for f in ir['features']):
            methods=[m['name'] for m in script['functions'] if not m['name'].startswith('@') and not m.get('static')]
            for target in [cls,*variants.get(path,{}).values()]:
                lines.append(imp('registerGroupMembers')+'('+target+'.prototype,'+
                             q(methods)+','+q(script.get('fields',[]))+');')
    if any(f['id']=='scripts' for f in ir['features']):
        lines.append('  const scriptRefs = {')
        for path,cls in classes.items():
            script=ir['scripts'][path]
            args=[resource_path(path),q(script.get('global_name','')),cls,q(script.get('storage',[]))]
            args.extend([str(script.get('initializer_args') or 0),str(script.get('initializer_required') or 0),q(script['base'])])
            if any(f['id']=='script_info' for f in ir['features']):
                parent='()=>scriptRefs['+resource_path(script['parent'])+']' if 'parent' in script else 'undefined'
                names=[m['name'] for m in script['functions'] if not m['name'].startswith('@')]
                args.extend([parent,q(names),q(list(script['signals'])),q(script.get('tool',False)),q(script.get('abstract',False))])
            lines.append('    '+resource_key(path)+':new '+imp('GDScript')+'('+', '.join(args)+'),')
        lines.append('  };')
        for path,types in sorted(variants.items()):
            for variant in types.values():
                lines.append('  '+imp('attachScript')+'('+variant+',scriptRefs['+resource_path(path)+']);')
    if ir.get('saveSlots'):
        lines.append('  const saveResources=new '+imp('ResourceSaver')+'(userFiles,'+q(ir['saveSlots'])+',key=>scriptRefs[key]);')
    if 'project_classes' in cfg:
        entries=','.join('['+q(row['path'])+',scriptRefs['+resource_path(row['path'])+']]' for row in cfg['project_classes'])
        lines.append('  const projectClasses=new Map(['+entries+']);')
        lines.append('  function resolveClass(key){if(!projectClasses.has(key))throw TypeError("Class outside declared scope");return projectClasses.get(key);}')
    if 'dynamic_methods' in ir:
        from p6_script_methods import SCALARS
        rows=[]
        for spec in ir['dynamic_methods']:
            targets=[]
            for entry in spec['choices']:
                params=','.join(q(t) if t in SCALARS else constructor(t) for t in entry['params'])
                targets.append('['+classes[entry['path']]+','+str(entry['required'])+',['+params+']]')
            rows.append('['+q(spec['name'])+',['+','.join(targets)+']]')
        lines.append('  const methodScope=new '+imp('MethodScope')+'(['+','.join(rows)+']);')
    if 'script_reflection' in ir:
        # The recorded API is still checked in full by the linker. Only
        # project the parts inspected by live script operations into the game.
        sites={s.rsplit('::',1)[-1] for s in ir.get('metadata_sites',())}
        need_fields=not sites or sites.intersection({'get','set','get_property_list','Expression'})
        need_methods=not sites or 'get_method_list' in sites
        need_signals=not sites or 'has_signal' in sites
        signal_pool={}
        if need_signals:
            from collections import Counter
            counts=Counter(tuple(s['signals']) for s in ir['script_reflection'])
            for names,count in sorted(counts.items()):
                if names and count>1 and (count-1)*len(q(names))>32+24*count:
                    signal_pool[names]=len(signal_pool)
            if signal_pool:lines.append('  const signalTable='+q(list(signal_pool))+';')
        rows=[]
        for spec in ir['script_reflection']:
            names=tuple(spec['signals']) if need_signals else ()
            signals='signalTable['+str(signal_pool[names])+']' if names in signal_pool else q(names)
            metadata=','.join((q(spec['fields']) if need_fields else '[]',
                               q(spec['methods']) if need_methods else '[]',signals))
            rows.append('[scriptRefs['+resource_path(spec['path'])+'],'+metadata+']')
        lines.append('  const scriptReflection=new '+imp('ScriptReflection')+'(['+','.join(rows)+']);')
    if constants:lines.insert(constant_slot,'  const scriptConstants=[];')
    lines.extend(static_initializers)
    services=[k+': new '+imp(v)+'()' for f in ir['features'] for k,v in f['services'].items()]
    services+=['jitter:config.jitter','maxSteps:config.max_steps']
    if any(f['id'] in ('ui_line_edit','ui_text_edit') for f in ir['features']):services.append('textInput:display?.textInput')
    if any(f['id']=='ui_link_button' for f in ir['features']):services.append('openURI:display?.openURI')
    if any(f['id']=='control_cursor' for f in ir['features']):services.append('cursorWindow:display?.windowState')
    if 'http' in services_used:services.append('network:display?.network')
    if 'engine_state' in services_used:services.append('timing:scriptEngine')
    if 'performance' in services_used:services.append('performance:scriptPerformance')
    if cfg.get('physics_interpolation'):services.append('physicsInterpolation:config.physics_interpolation')
    if 'gravity2d' in cfg:services.append('gravity2d:new '+imp('Vector2')+'(...config.gravity2d)')
    if 'damping2d' in cfg:services.append('damping2d:config.damping2d')
    if any(f['id']=='mouse_input' for f in ir['features']):
        services.append('emulateMouseFromTouch:config.emulate_mouse_from_touch??true')
        services.append('emulateTouchFromMouse:config.emulate_touch_from_mouse??false')
    if any(f['id']=='audio' for f in ir['features']):services.append('audio')
    if 'audio_server' in services_used:services.append('audioServer:scriptAudio')
    if animated_textures:services.append('textureClock')
    if 'translation' in services_used:services.append('translation:scriptLocale')
    if 'instance_scope' in services_used:services.append('instances')
    if runner=='Game':
        services.append('viewport:'+('scriptViewport' if display_server else viewport))

    node_fields=('name','path','type','script','file')
    if any(f['id']=='node_groups' for f in ir['features']):node_fields+=('groups','owner','unique_name_in_owner')
    def node_spec(n,relative=False,local=None):
        native.add(imp(n['type']))
        props=','.join('['+q(k)+','+scene_val(v,local)+']' for k,v in n['props'])
        spec=n
        if n['type'] in variants.get(n.get('script'),{}):
            spec={**n,'script':n['script']+'#'+n['type']}
        def field(k):
            if relative and k=='owner':return 'ownerPath'
            if relative and k=='path':return 'ownerPath+'+q(spec['path'][len(spec['owner']):])
            return resource_path(spec[k]) if k in ('script','file') else q(spec[k])
        node=','.join(k+':'+field(k) for k in node_fields if k in spec)
        if 'duplicate' in ir and n.get('script') in ir['duplicate']['scripts']:
            node+=',storage:duplicates.scripts['+resource_path(n['script'])+']'
            arrays=ir['duplicate'].get('node_arrays',{}).get(n['script'])
            if arrays:node+=',nodeArrays:'+q(arrays)
        if 'refs' in n:node+=',refs:'+q(n['refs'])
        if 'metadata' in n:
            node+=',metadata:['+','.join('['+q(k)+','+scene_val(v,local)+']' for k,v in n['metadata'])+']'
        return '{'+node+',props:['+props+']}'

    def bind(slots,key):
        return slots.setdefault(key,'local'+str(len(slots)))

    # Repeated packed-scene instances share source code, never objects. The
    # relative expansion is exact string concatenation, with no path lookup or
    # parsing. Owners, refs, resource identities and evaluation order are kept.
    # Each call recreates mutable props and runs lazy resource loads on demand.
    def repeated_nodes():
        grouped={};calls={}
        for path,scene in sorted(ir['templates'].items()):
            for n in scene['nodes']:
                owner=n.get('owner')
                if isinstance(owner,str) and owner and n['path'].startswith(owner+'/'):
                    # Hoisted builders receive local resources from the owning factory.
                    params={}
                    expression=node_spec(n,True,lambda key:bind(params,key))
                    grouped.setdefault((expression,tuple(params.items())),[]).append(n)
        count=0
        for (expression,params),nodes in grouped.items():
            if len(nodes)<2:continue
            key='buildNode'+str(count)
            names=dict(params)
            args=''.join(','+name for name in names.values())
            signature='(ownerPath'+args+')' if args else 'ownerPath'
            factory='  const '+key+'='+signature+'=>('+expression+');'
            uses=[key+'('+q(n['owner'])+args+')' for n in nodes]
            if (len(factory.encode())+sum(len(c.encode()) for c in uses)+1 >=
                    sum(len(node_spec(n,local=names.__getitem__).encode()) for n in nodes)):continue
            lines.append(factory)
            count+=1
            calls.update((id(n),(key,tuple(names))) for n in nodes)
        return calls

    def descriptor(scene,bindings=None):
        resolve=material_keys(scene['nodes'],local_paths) if local_paths else None
        def node(n):
            def local(ref):return bind(bindings,resolve(n['path'],ref))
            if id(n) in node_calls:
                name,params=node_calls[id(n)]
                return name+'('+q(n['owner'])+''.join(','+local(key) for key in params)+')'
            return node_spec(n,local=local if bindings is not None else None)
        nodes=[node(n) for n in scene['nodes']]
        return '{nodes:['+',\n'.join(nodes)+'],connections:'+q(scene['connections'])+'}'

    def scene_factory(scene):
        bindings={}
        data=descriptor(scene,bindings)
        args=',native,scripts'+(',duplicates' if 'duplicate' in ir else '')
        create='instantiate('+data+args+')'
        if not bindings:return '()=>'+create
        copies=[name+'=resources.load('+resource_path(path)+').duplicate()'
                for (_,_,path),name in bindings.items()]
        return '()=>{const '+','.join(copies)+';return '+create+'}'

    native=set()
    node_calls=repeated_nodes() if packaged else {}
    if push_sites:
        lines.insert(push_slot,('  ' if scoped else '')+'const pushCounts=[];')
    if actions:
        lines.append('  const inputMap=new '+imp('InputMap')+'('+q(ir['actions'])+',display?.platformFeatures);')
        lines.append('  const input=new '+imp('ActionState')+'(inputMap);')
        if ir['project'].get('ignore_joypad_on_unfocused_application'):
            lines.append('  input.ignore_joypad_on_unfocused_application=true;')
        services.append('input')
    if not scoped:lines.append('export function instantiateScene(){')
    for i,shape in sorted(shapes.items()):
        lines.append('  const shape'+str(i)+'=new '+imp('RectangleShape2D')+'('+scene_val(shape['v'])+
                     ','+q(shape.get('resourcePath',''))+');')
    if not packaged:
        for path,var in direct_textures.items():
            if 'portable' in ir['textures'][path]:
                lines.append('  const '+var+'='+portable_texture(path,ir['textures'][path])+';')
                continue
            lines.append('  const '+var+'=Object.freeze('+q(dict(resource_path=path,**ir['textures'][path]))+');')
        scene=descriptor(ir['scene'])
        lines.extend(['  const scene = '+scene+';',
            '  const root=instantiate(scene,{'+','.join(sorted(native))+'},{'+','.join(scripts)+'});'])
        if actions:lines.append('  controls.set(root,input);')
        if 'engine_state' in services_used:lines.append('  timings.set(root,scriptEngine);')
        if display_server:lines.append('  viewports.set(root,scriptViewport);')
        if 'audio_server' in services_used:lines.append('  mixers.set(root,scriptAudio);')
        if animated_textures:lines.append('  textureClocks.set(root,textureClock);')
        if 'translation' in services_used:lines.append('  locales.set(root,scriptLocale);')
        if 'instance_scope' in services_used:lines.append('  scopes.set(root,instances);')
        lines.extend(['  return root;', '}', 'export function entryNode(root){return root;}',
                      'export function createGame(root,readImage,display,audio){',
                      '  if(root===undefined) root=instantiateScene(readImage,display,audio);'])
        if display_server:
            lines.append('  const scriptViewport=viewports.get(root);')
            lines.append('  if(!scriptViewport)throw Error("Expected a root from instantiateScene()");')
        if actions:
            lines.append('  const input=controls.get(root);')
            lines.append('  if(!input)throw Error("Expected a root from instantiateScene()");')
        if 'engine_state' in services_used:
            lines.append('  const scriptEngine=timings.get(root);')
            lines.append('  if(!scriptEngine)throw Error("Expected a root from instantiateScene()");')
        if 'audio_server' in services_used:
            lines.append('  const scriptAudio=mixers.get(root);')
            lines.append('  if(!scriptAudio)throw Error("Expected a root from instantiateScene()");')
        if animated_textures:
            lines.append('  const textureClock=textureClocks.get(root);')
            lines.append('  if(!textureClock)throw Error("Expected a root from instantiateScene()");')
        if 'instance_scope' in services_used:
            lines.append('  const instances=scopes.get(root);')
            lines.append('  if(!instances)throw Error("Expected a root from instantiateScene()");')
        if 'translation' in services_used:
            lines.append('  const scriptLocale=locales.get(root);')
            lines.append('  if(!scriptLocale)throw Error("Expected a root from instantiateScene()");')
        lines.extend(['  return new '+runner+'(root,config.fps,{'+','.join(services)+'});','}'])
    else:
        definitions=[]
        duplicate_scenes=[]
        for path,info in sorted(ir['graph'].items()):
            kind=info['kind']
            fields=['kind:'+q(kind)]
            if path in ir.get('catalog',{}):
                if kind=='Resource':
                    from scripted_resource import factory as scripted
                    create=scripted(path,ir['catalog'][path],classes,scene_val,q)
                else:create=factory(path,ir['catalog'][path],imp,q)
                fields=['kind:"Resource"','type:'+q(kind),'bases:'+q(ir['bases'][kind]),
                        'create:()=>'+create]
            for field in ('dependencies','preloads'):
                if info[field]:fields.append(field+':['+','.join(map(resource_path,info[field]))+']')
            if info['kind']=='PackedScene':
                if 'sceneStates' in ir:
                    from scene_state import emit as state_factory
                    fields.append('readState:'+state_factory(path,ir['sceneStates'][path],imp,q,resource_path,scene_val))
                create=scene_factory(ir['templates'][path])
                if 'duplicate' in ir:
                    duplicate_scenes.append(resource_key(path)+':'+create)
                    fields.append('create:duplicates.scenes['+resource_path(path)+']')
                else:
                    fields.append('create:'+create)
            elif info['kind']=='RectangleShape2D':
                fields.append('create:()=>shape'+str(ir['rectangles'][path]['id']))
            elif info['kind']=='Texture2D':
                image=ir['textures'][path]
                fields.extend(k+':'+q(v) for k,v in sorted(image.items()) if k not in ('gradient','gradient1d','canvas','noise','portable'))
                if 'format' in image:fields.append('readPixels:display?.readPixels')
                if 'canvas' in image:
                    maps=image['canvas']
                    props=['texture_filter:'+q(maps['filter']),'texture_repeat:'+q(image.get('repeat',0)),
                           'specular_color:new '+imp('Color')+'(...'+q(maps['color'])+')',
                           'specular_shininess:'+q(maps['shine'])]
                    for slot in ('diffuse','normal','specular'):
                        if slot not in maps:continue
                        dep=maps[slot]
                        if dep in ir['textures']:
                            value='resources.load('+resource_path(dep)+')'
                        else:
                            args=[q(dep),q(image['asset']),q(image['width']),q(image['height'])]
                            if 'format' in image:args.extend(['0',q(image['format']),'display?.readPixels'])
                            value='new '+imp('Texture2D')+'('+','.join(args)+')'
                        props.append(slot+'_texture:'+value)
                    fields.append('create:()=>Object.assign(new '+imp('CanvasTexture')+'('+q(path)+'),{'+','.join(props)+'})')
                elif 'noise' in image:
                    args=[q(path),q(image['asset']),q(image['width']),q(image['height']),q(image['noise'])]
                    fields.extend(['type:"NoiseTexture2D"','create:()=>new '+imp('NoiseTexture2D')+'('+','.join(args)+')'])
                elif 'portable' in image:
                    fields.extend(['type:"PortableCompressedTexture2D"','create:()=>'+portable_texture(path,image)])
                elif 'gradient' in image:
                    ramp=image['gradient']
                    args=[q(path),q(image['asset']),q(image['width']),q(image['height']),
                          'resources.load('+resource_path(ramp['path'])+')',q(ramp['shape'])]
                    fields.append('create:()=>new '+imp('GradientTexture2D')+'('+','.join(args)+')')
                elif 'gradient1d' in image:
                    ramp=image['gradient1d']
                    args=[q(path),q(image['asset']),q(image['width']),
                          'resources.load('+resource_path(ramp['path'])+')']
                    fields.append('create:()=>new '+imp('GradientTexture1D')+'('+','.join(args)+')')
            definitions.append(resource_key(path)+':{'+','.join(fields)+'}')
        lines.append('  const native={'+','.join(sorted(native))+'},scripts={'+','.join(scripts)+'};')
        if 'duplicate' in ir:
            lines.append('  const duplicates={native:'+q(ir['duplicate']['native'])+
                         ',scripts:'+q(ir['duplicate']['scripts'])+',scenes:{'+',\n'.join(duplicate_scenes)+'}};')
        aliases='{'+','.join(q(k)+':'+resource_path(v) for k,v in ir['aliases'].items())+'}'
        loader='PackagedResourceLoader' if manifest else 'ResourceLoader'
        lines.append('  const resources=new '+imp(loader)+'({\n    '+',\n    '.join(definitions)+
                     '\n  },'+aliases+(',packages);' if manifest else ',readImage,assets);'))
        if ir.get('resourceUIDs'):
            lines.append('  resources.linkUIDs('+q(ir['resourceUIDs'])+');')
        if 'resourceIndex' in ir:
            lines.append('  resources.linkIndex('+q(ir['resourceIndex'])+');')
        lines.append('  const project=new '+imp('ProjectTree')+'(resources,config.fps,{'+','.join(services)+'});')
        if any(f['id']=='navigation' for f in ir['features']):
            lines.append('  const scriptNavigation='+imp('NavigationServer2D')+'.forTree(project);')
        if 'resource_scope' in cfg:
            lines.append('  const resourceScope=new '+imp('ResourceScope')+'(resources,config.resource_scope);')
        # Scene loads recursively prime serialized dependencies. Only script
        # autoloads have no owning scene that could prime their constants.
        eager=set()
        for a in ir['autoloads']:
            script=a.get('script')
            while script:
                eager.update(p for p in ir['graph'][script]['preloads'] if p in ir['templates'] or p in ir['textures'] or p in ir.get('catalog',{}))
                script=ir['scripts'][script].get('parent')
        for path in sorted(eager):lines.append('  resources.load('+resource_path(path)+');')
        auto=[]
        for x in ir['autoloads']:
            create='new '+classes[x['script']]+'()' if 'script' in x else 'resources.scene('+resource_path(x['path'])+').instantiate()'
            auto.append('{name:'+q(x['name'])+',singleton:'+q(x['singleton'])+',create:()=>'+create+'}')
        link=imp('preparedTree')
        stage=',new '+imp('Window')+'(project.viewport)' if any(f['id']=='viewports' for f in ir['features']) else ''
        lines.extend(['  return project.prepare(config.entry,['+','.join(auto)+']'+stage+');','}',
            'export function entryNode(root){return '+link+'(root).current_scene;}',
            'export function createGame(root,readImage,display,audio'+session+'){',
            '  if(root===undefined) root=instantiateScene(readImage,display,audio'+session+');',
            '  const tree='+link+'(root);',
            '  return new '+runner+'(root,config.fps,tree.services,tree);','}'])
    # ES modules keep the full public surface. A closed, linked game may use
    # the smaller implementation if no script, scene or track uses extensions.
    active={f['id'] for f in ir['features']}
    if 'memberInfo' in ir:
        aliases={'Object':'GDObject','SceneTree':'ProjectTree'}
        for native,data in ir['memberInfo'].items():
            symbol=aliases.get(native,native)
            if symbol in imports:
                lines.insert(0,imp('registerMemberInfo')+'('+symbol+'.prototype,'+q(data)+');')
    if 'native_names' in ir:
        if 'MenuButton' in imports or 'ui_option_popup' in active:imp('PopupMenu')
        if 'Tree' in imports:imp('TreeItem')
        if 'AcceptDialog' in imports or 'ConfirmationDialog' in imports:
            for internal in ('Button','Label','Panel','HBoxContainer','Control'):imp(internal)
        if 'ui_split_touch' in active:imp('TextureRect')
        if 'SpinBox' in imports:
            imp('LineEdit')
            imp('Timer')
        if 'ColorPickerButton' in imports:
            imp('ColorPicker')
            imp('PopupPanel')
        if 'TileMap' in imports:imp('TileMapLayer')  # Internal children are visible to get_child(i, true).
        aliases={'Object':'GDObject','SceneTree':'ProjectTree'}
        tags=[]
        for name,bases in ir['native_names'].items():
            symbol=aliases.get(name,name)
            if symbol in imports:tags.append('['+symbol+','+q(bases)+']')
        if tags:lines.insert(0,imp('registerNativeTypes')+'(['+','.join(tags)+']);')
    for name,feature,subset in (('Sprite2D','sprite_sheet','WholeSprite2D'),
                                 ('CharacterBody2D','physics','EmptyCharacterBody2D')):
        if name=='Sprite2D' and 'canvas_rect' in active:continue
        if name in imports and feature not in active:
            imports.remove(name)
            imports.update((name+' as Full'+name,subset))
            lines.insert(0,'const '+name+'=typeof GDMINI_STATIC_PROFILE!=="undefined" && GDMINI_STATIC_PROFILE ? '+subset+' : Full'+name+';')
    return 'import { '+', '.join(sorted(imports))+' } from "@gdmini/engine2d";\n'+'\n'.join(lines)+'\n'
