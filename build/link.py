"""Declare the engine inputs needed by one package before code generation."""
from pathlib import PurePosixPath
import copy,math
from image_files import texture
from registry import Registry,symbol
from source import check, Unsupported, sha, FOCUS_ACTIONS, files as project_files
from ir import normalize
from p6_script_numbers import link_numbers
from domains import calls,verify_phases
from native_calls import verify_patterns,verify_interpolators
from dependencies import dependencies
from catalog import validate_resources,validate_node,prepare,UI_NODES
from sprites import TEXTURE_TYPES
from physics import KINDS as PHYSICS_SHAPES, validate_node as validate_physics

def combine(prefix,path):
    if path in ('','.'):return prefix
    suffix=path.removeprefix('./')
    check(not suffix.startswith(('/', '%')) and '..' not in suffix.split('/'),'NODE_PATH',prefix,path)
    return prefix+'/'+suffix
def flatten(scenes,path,prefix='.',stack=()):
    check(path in scenes and path not in stack,'SCENE_CYCLE',path,' -> '.join(stack))
    nodes=[];edges=[];index={}
    for n in scenes[path]['nodes']:
        where=path+'#'+n['path'];full=combine(prefix,n['path'])
        if 'instance' in n:
            child=flatten(scenes,n['instance'],full,(*stack,path))
            item=child['nodes'][0]
            nodes.extend(child['nodes']);edges.extend(child['connections'])
            index.update({item['path']:item for item in child['nodes']})
        elif not n.get('type'):
            # SceneState represents edits to descendants of an inherited or
            # nested scene with an empty type. Only a prior instance can
            # supply the class. Never invent a node or apply an edit twice.
            check(full in index,'INHERITED_NODE',where,n['name'])
            item=index[full]
        else:
            item={**copy.deepcopy(n),'path':full,'source':where}
            nodes.append(item)
            index[full]=item
        if 'instance' in n or not n.get('type'):
            item['name']=n['name']
            if n.get('script'):item['script']=n['script']
            if n.get('groups'):item['groups']=list(dict.fromkeys(item.get('groups',[])+n['groups']))
            if 'unique_name_in_owner' in n:item['unique_name_in_owner']=n['unique_name_in_owner']
            item['props']+=copy.deepcopy(n['props'])
        if n['path']=='.':item['file']=path
        for _,v in item['props']:
            if isinstance(v,dict) and v.get('k')=='ViewportTexture':v.setdefault('origin',prefix)
        if n.get('owner'):item['owner']=combine(prefix,n['owner'])
    for edge in scenes[path]['connections']:
        edges.append({**edge,'from':combine(prefix,edge['from']),'to':combine(prefix,edge['to'])})
    return dict(nodes=nodes,connections=edges)

def resolve_node(by_path,origin,relative):
    current=origin
    for part in relative.split('/'):
        if not current:return None
        path=current['path']
        if part=='..':
            current=by_path.get(path.rpartition('/')[0])
        elif part.startswith('%'):
            def owned(scope):
                if scope is None:return None
                return next((n for n in by_path.values() if n.get('owner')==scope and
                             n.get('unique_name_in_owner') and n['name']==part[1:]),None)
            current=owned(path) or owned(current.get('owner'))
        elif part!='.':
            current=by_path.get(path+'/'+part)
    return current
def verify_node_paths(scripts,scene,by_path,reg,errors,raw):
    for path,script in scripts.items():
        functions={fn['name']:fn for fn in script['functions']}
        uses=[n for n in scene['nodes'] if n.get('script') and path in reg.parents(n['script'])]
        if not uses:continue
        for fn,f in functions.items():
            for ln,expr in calls(f['body']):
                method=expr['link'].split('@')[0];loc=f'{path}:{ln}'
                if method=='Node.get_node' and expr['base']['kind']=='self':
                    source=expr['args'][0]
                    key=None;default=None
                    if source.get('helper')=='checkedNodePath':
                        if source['args'][0].get('kind')!='field':continue
                        key=source['args'][0]['name']
                        # Preserve static scene validation for exported paths.
                        # The generated runtime also validates later changes.
                        for initial in functions.get('@implicit_new',{}).get('body',[]):
                            dest=initial.get('dst',{})
                            if dest.get('kind')=='field' and dest.get('name')==key:
                                default=initial['expr'].get('value')
                    for item in uses:
                        rel=dict(item['props']).get(key,default) if key is not None else source['value']
                        if not isinstance(rel,str) or key is not None and (rel.startswith('/') or ':' in rel):
                            errors.append(Unsupported('DYNAMIC_PATH',loc,key or 'get_node','relative exported default required').issue)
                            continue
                        if rel=='/root' or rel.startswith('/root/'):continue
                        if not resolve_node(by_path,item,rel):
                            depth=0 if item['path']=='.' else len(item['path'].split('/'))-1
                            climbs=0
                            above_root=False
                            for seg in rel.split('/'):
                                if seg=='..':
                                    climbs+=1
                                    if climbs>depth:
                                        above_root=True
                                        break
                                elif seg and seg!='.':
                                    climbs-=1
                            if above_root and item['source'].split('#',1)[0]!=raw['project']['entry']:
                                continue
                            if 'path_issue' in expr:
                                raw.setdefault('warnings',[]).append(dict(code='PARTIAL_NODE_PATH',where=loc,
                                    feature=rel,detail='Absent in '+item['source']+'. The lookup reports NODE_NOT_FOUND and returns null.'))
                                continue
                            errors.append(Unsupported('UNRESOLVED_PATH',loc,rel,'from '+item['path']).issue)
def display_profile(config):
    for k in ('width','height'):
        check(type(config[k]) is int and config[k]>0,'VIEWPORT_SIZE','project.godot',k,str(config[k]))
    canvas=config.get('stretch')=='canvas_items'
    check(config.get('aspect','keep') in (('keep','ignore','expand') if canvas else ('keep','ignore')),'VIEWPORT_ASPECT','project.godot','display/window/stretch/aspect')
    check(config.get('stretch','disabled') in ('disabled','viewport','canvas_items')
          and (config.get('stretch_rounding','fractional')=='fractional' or
               (canvas and config.get('stretch_rounding')=='integer' and config.get('aspect')=='expand'))
          and config.get('stretch_scale',1)==1,
          'STRETCH_MODE','project.godot','display/window/stretch','integer scaling requires canvas_items with expand')
    check(not config.get('snap') or (canvas and config.get('snap_transforms') and config.get('snap_vertices')),'PIXEL_SNAP','project.godot','rendering/2d/snap')
    filter_id=config.get('texture_filter',1)
    check(filter_id in (0,1),'TEXTURE_FILTER','project.godot','default_texture_filter','nearest or linear required')
    check(config.get('texture_repeat',0) in (0,1,2),'TEXTURE_REPEAT','project.godot','default_texture_repeat')
    return dict(config,sampling=('nearest','linear')[filter_id])

def canvas_value(key,value,loc):
    options={'texture_filter':(0,1,2),'texture_repeat':(0,1,2,3),'canvas_item_default_texture_repeat':(0,1,2,3),
             'anchor_mode':(0,1),'mouse_filter':(0,1,2),
             'grow_horizontal':(0,1,2),'grow_vertical':(0,1,2),'layout_mode':(0,1,2,3)}
    if key=='focus_mode':check(type(value) is int and value in (0,1,2,3),'CANVAS_MODE',loc,key,str(value))
    if key in ('mouse_behavior_recursive','focus_behavior_recursive'):
        check(type(value) is int and value in (0,1,2),'CANVAS_MODE',loc,key,str(value))
    if key in options:check(value in options[key],'CANVAS_MODE',loc,key,str(value))
    if key=='zoom':check(all(abs(v)>=1e-5 for v in value['v']),'CAMERA_ZOOM',loc,key,'zero zoom')
    if key=='z_index':check(-4096<=value<=4096,'Z_INDEX',loc,key)
    if key=='anchors_preset':check(-1<=value<=15,'ANCHOR_PRESET',loc,key)
    if key in ('size_flags_horizontal','size_flags_vertical'):
        check(type(value) is int and value in (0,1,2,3,4,6,8,10),'UI_LAYOUT',loc,key)
    if key=='size_flags_stretch_ratio':
        check(type(value) in (int,float) and math.isfinite(value) and value>0,'UI_LAYOUT',loc,key)

def bind_scene_fields(node,info,reg,all_nodes):
    """Separate scene metadata and typed node references from value properties."""
    loc=node['source']
    if info and info['base']!=node['type']:
        actual=node['type']
        check(info['base'] in reg.lineage(actual),'BASE_MISMATCH',loc,actual+' / '+info['base'],
              'native object must derive from the script base')
        names=set(info['fields']+info['signals']+info['methods'])
        for cls in reg.lineage(actual):
            if cls==info['base']:break
            collisions=names.intersection(item['name'] for kind in ('properties','methods','signals')
                                         for item in reg.native[cls].get(kind,[]))
            check(not collisions,'ATTACHED_SCRIPT_COLLISION',loc,cls+', '+', '.join(sorted(collisions)))
        reg.feature('scene_bindings',loc)
        if 'CanvasItem' in reg.lineage(actual) and any('_notification' in reg.scripts[p]['methods'] for p in reg.parents(node['script'])):
            reg.feature('canvas_notifications',loc)
    props=[]
    for key,value in node['props']:
        if isinstance(value,dict) and value.get('k')=='ViewportTexture':
            check(node['type'] in ('TextureRect','Sprite2D') and key=='texture','VIEWPORT_TEXTURE',loc,key)
            target=resolve_node(all_nodes,all_nodes.get(value.get('origin','.')),value['viewport'])
            check(target and target['type']=='SubViewport','VIEWPORT_TEXTURE',loc,value['viewport'])
            check(not node['path'].startswith(target['path']+'/'),'VIEWPORT_FEEDBACK',loc,value['viewport'])
            reg.prop(node['type'],key,loc,True)
            reg.use('ViewportTexture',loc)
            node.setdefault('refs',[]).append([key,target['path'],value['viewport']])
            continue
        if key.startswith('metadata/'):
            name=key.removeprefix('metadata/')
            check(name.isidentifier(),'METADATA_NAME',loc,name)
            reg.feature('scripts',loc);reg.feature('scene_bindings',loc)
            node.setdefault('metadata',[]).append([name,value])
            continue
        if info and key in info['exports'] and key in info.get('node_arrays',{}):
            field=info['node_arrays'][key]
            kind=reg.global_names.get(field,field)
            check('Node' in reg.lineage(kind) and info['field_types'].get(key)=='Array'
                  and type(value) is dict and value.get('k')=='Array' and type(value.get('v')) is list,
                  'NODE_REFERENCE_TYPE',loc,key,'expected a typed node array')
            paths=[]
            for i,item in enumerate(value['v']):
                slot=key+'['+str(i)+']'
                if item is None or item=='':
                    paths.append(None)
                    continue
                check(type(item) is str,'NODE_REFERENCE_TYPE',loc,slot,'expected a serialized NodePath')
                target=resolve_node(all_nodes,node,item)
                check(target is not None,'NODE_REFERENCE',loc,slot,item)
                if kind.startswith('script:'):
                    ok=target.get('script') and kind[7:] in reg.parents(target['script'])
                else:ok=kind in reg.lineage(target['type'])
                check(ok,'NODE_REFERENCE_TYPE',loc,slot,item+' must be '+field)
                paths.append(target['path'])
            reg.feature('scene_bindings',loc)
            node.setdefault('refs',[]).append([symbol(key,loc),paths])
            continue
        if info and key in info['exports'] and isinstance(value,str):
            field=info['field_types'].get(key,'')
            kind=reg.global_names.get(field,field)
            if 'Node' in reg.lineage(kind):
                target=resolve_node(all_nodes,node,value) if value else None
                check(target is not None,'NODE_REFERENCE',loc,key,value)
                if kind.startswith('script:'):
                    ok=target.get('script') and kind[7:] in reg.parents(target['script'])
                else:ok=kind in reg.lineage(target['type'])
                check(ok,'NODE_REFERENCE_TYPE',loc,key,value+' must be '+field)
                reg.feature('scene_bindings',loc)
                node.setdefault('refs',[]).append([symbol(key,loc),target['path']])
                continue
        props.append([key,value])
    node['props']=props

def validate_scene(scene,raw,scripts,reg,problems,*,script_repeat=False):
    by_path={}
    repeat_nodes=set()
    all_nodes={n['path']:n for n in scene['nodes']}
    unique=set()
    for n in scene['nodes']:
        t=n['type'];loc=n['source']
        try:
            check(n['path'] not in by_path,'PATH_CONFLICT',loc,n['path'])
            by_path[n['path']]=n
            reg.use(t,loc,True)
            if n.get('unique_name_in_owner') or n.get('groups'):
                reg.feature('node_groups',loc)
                check(all(isinstance(g,str) and g for g in n.get('groups',[])),'NODE_GROUP',loc,'empty group')
            if n.get('owner'):
                check(n['owner'] in by_path and n['path'].startswith(n['owner']+'/'),'NODE_OWNER',loc,n['owner'])
                if n.get('unique_name_in_owner'):
                    token=n['owner'],n['name']
                    check(token not in unique,'UNIQUE_NAME',loc,n['name'])
                    unique.add(token)
            parent=by_path.get(n['path'].rsplit('/',1)[0]) if n['path']!='.' else None
            if any(k=='layout_mode' and v==2 for k,v in n['props']):
                # Packed scenes can retain editor layout mode 2 after a child
                # leaves a Container. A plain Control still owns its offsets.
                check(parent and 'Control' in reg.lineage(parent['type']),'CANVAS_MODE',loc,'layout_mode','requires a Control parent')
            info=raw['scripts'].get(n.get('script'))
            bind_scene_fields(n,info,reg,all_nodes)
            if t in ('Skeleton2D','Bone2D','Polygon2D'):
                from skeleton_bindings import validate_rig
                validate_rig(n,all_nodes,resolve_node,raw)
            if any(k=='clip_children' for k,_ in n['props']):
                from masks import validate as validate_mask
                validate_mask(n,by_path,reg)
            # A static sibling selecting repeat cannot relax this sprite's
            # source bounds. Only a direct chain of CanvasItems inherits it.
            if t=='SubViewport':
                if dict(n['props']).get('canvas_item_default_texture_repeat'):
                    repeat_nodes.add(n['path'])
            elif 'CanvasItem' in reg.lineage(t):
                options=dict(n['props'])
                if options.get('texture_repeat') or (parent and parent['path'] in repeat_nodes and
                        (parent['type']=='SubViewport' or not options.get('top_level'))):
                    repeat_nodes.add(n['path'])
                if t=='TextureRect' and options.get('stretch_mode')==1:reg.feature('canvas_repeat',loc)
            validate_node(n,raw,canvas_repeat=script_repeat or n['path'] in repeat_nodes)
            if t=='TouchScreenButton':
                from input_bindings import validate_touch_button
                validate_touch_button(dict(n['props']),reg,loc)
            validate_physics(n,raw,parent,reg)
            if t=='SubViewport':
                settings=dict(n['props'])
                check(settings.get('render_target_update_mode',2) in (2,4) and
                      settings.get('render_target_clear_mode',0)==0 and settings.get('msaa_2d',0) in (0,1,2,3),
                      'VIEWPORT_MODE',loc,'clear every frame and update when visible or always')
                if settings.get('msaa_2d',0):
                    raw.setdefault('warnings',[]).append(dict(code='MSAA_2D_IGNORED',where=loc,
                        feature='msaa_2d',detail='Godot 4.8 Compatibility GLES3 uses single-sample 2D targets'))
            for key,value in n['props']:
                if key in ('material','use_parent_material') and 'CanvasItem' in reg.lineage(t):
                    from materials import validate_slot
                    validate_slot(key,value,loc,raw)
                if key=='resources' and t=='ResourcePreloader':
                    from dependencies import validate_preloader
                    for asset in validate_preloader(value,raw,loc):
                        if asset['k']=='RectangleShape2D':reg.use('RectangleShape2D',loc)
                if key=='gdmini_spawnables' and t=='MultiplayerSpawner':
                    from rpc_bindings import validate_spawnables
                    validate_spawnables(value,raw['scenes'],loc)
                    reg.use('PackedScene',loc)
                    continue
                if key=='gdmini_animations' and t in ('AnimationPlayer','AnimationTree') and isinstance(value,dict) and value.get('k')=='Libraries':
                    continue
                if key=='gdmini_playback' and t=='AnimationPlayer' and isinstance(value,dict) and value.get('k')=='Data':
                    continue  # Validated against all libraries in animations.bind().
                if key=='gdmini_parameters' and t=='AnimationTree' and isinstance(value,dict) and value.get('k')=='Data':
                    continue
                if key=='gdmini_tilemap' and t=='TileMap':
                    if any('modulate' in layer for layer in value['v']):reg.feature('tint',loc)
                    continue  # Only tilemap.validate_node can create this table.
                if key=='gdmini_ui' and t in UI_NODES and isinstance(value,dict) and value.get('k')=='UiStyle':
                    continue
                if key=='gdmini_styleboxes' and t in UI_NODES and isinstance(value,dict) and value.get('k')=='Array':
                    from dependencies import value_paths
                    from ui_stylebox import KINDS
                    for child in value_paths(value):
                        check(reg.scene_types.get(child) in KINDS,'STYLEBOX_DATA',loc,child)
                        reg.use(reg.scene_types[child],loc)
                    continue
                if key=='gdmini_items' and t in ('OptionButton','TabBar','TabContainer','ItemList','MenuButton','PopupMenu') and isinstance(value,dict) and value.get('k')=='Array':
                    from dependencies import value_paths
                    for child in value_paths(value):
                        check(child in reg.scene_types,'MISSING_RESOURCE',loc,child)
                        reg.use(reg.scene_types[child],loc)
                    continue
                if key=='gdmini_panel_texture' and t in ('Panel','PanelContainer') and isinstance(value,dict) and value.get('k') in TEXTURE_TYPES:
                    continue
                if isinstance(value,dict) and value.get('k')=='PackedScene':
                    check(value['path'] in raw['scenes'],'MISSING_RESOURCE',loc,value['path'])
                    reg.use('PackedScene',loc)
                if isinstance(value,dict) and value.get('k') in ('Array','Dictionary'):
                    from dependencies import value_paths
                    reg.feature('collections',loc)
                    for child in value_paths(value):
                        check(child in reg.scene_types,'MISSING_RESOURCE',loc,child)
                        reg.use(reg.scene_types[child],loc)
                if isinstance(value,dict) and value.get('k')=='RectangleShape2D':
                    check(t in ('CollisionShape2D','ShapeCast2D','TouchScreenButton') and key=='shape','SHAPE_SLOT',loc,key)
                    check(isinstance(value['id'],int) and value['id']>=0 and all(d>0 for d in value['v']['v']),
                          'SHAPE_SIZE',loc,key,'positive dimensions required')
                    reg.use('RectangleShape2D',loc)
                elif key=='shape' and t in ('CollisionShape2D','ShapeCast2D','TouchScreenButton') and isinstance(value,dict) and value.get('k') in PHYSICS_SHAPES:
                    check(raw.get('catalog',{}).get(value.get('path'),{}).get('kind')==value['k'],
                          'SHAPE_TYPE',loc,key,'invalid shape reference')
                    reg.use(value['k'],loc)
                elif key=='shape' and value is not None and t in ('CollisionShape2D','ShapeCast2D','TouchScreenButton'):
                    raise Unsupported('SHAPE_TYPE',loc,key,'expected a linked 2D shape')
                symbol(key,loc)
                if not info or key not in info['exports']:
                    reg.prop(t,key,loc,True)
                    canvas_value(key,value,loc)
                if key=='wait_time':check(value>0,'RANGE',loc,key)
                if key=='process_callback':check(value in (0,1),'RANGE',loc,key)
                if key=='global_position':raise Unsupported('SCENE_PROPERTY',loc,key,'world transform not yet mounted')
        except Unsupported as err:problems.append(err.issue)
    for n in scene['nodes']:
        if n['type']=='AnimationPlayer':
            from animations import bind
            try:bind(n,by_path,raw,reg)
            except Unsupported as err:problems.append(err.issue)
        if n['type']=='AnimationTree':
            from blend_tree import bind_tree
            try:bind_tree(n,by_path,raw,reg)
            except Unsupported as err:problems.append(err.issue)
    valid_connections=[]
    for c in scene['connections']:
        loc=c['from']+' -> '+c['to']
        try:
            check(c['from'] in by_path and c['to'] in by_path,'CONNECTION_PATH',loc,c['signal'])
            sender=by_path[c['from']]
            signal=symbol(c['signal'],loc)
            count=raw['scripts'].get(sender.get('script'),{}).get('signal_arity',{}).get(signal)
            if count is None:count=reg.signal(sender['type'],signal,loc)
            check(c.get('flags',2) in (2,3,6,7,10,11,14,15),'CONNECTION_FLAGS',loc,signal)
            target=by_path[c['to']]
            method=symbol(c['method'],loc)
            # In a trusted, closed-program export a standard Callable whose
            # target no longer has a method can still be serialized in 4.8.
            # Object::emit_signalp skips invalid Callables. Retain the source
            # location in a build warning and omit this dead listener from
            # the closed delivery list. Wrong arity and unknown native
            # bindings remain errors. Ordinary exports still reject both.
            path=target.get('script')
            if ('scriptProfile' in raw and path and method not in reg.signatures(path)
                and not any(m['name']==method for t in reg.lineage(target['type'])
                            for m in reg.native[t].get('methods',[]))):
                place=sender['source']+' -> '+target['source']
                raw.setdefault('warnings',[]).append(dict(code='STALE_CONNECTION',where=place,
                    feature=method,detail='Missing callback for '+signal+' in '+path+' is skipped by Godot 4.8'))
                continue
            check(target.get('script') and reg.signatures(target['script']).get(method)==count,
                  'CONNECTION_METHOD',loc,method,f'expected {count} parameters for {signal}')
            reg.check_listener(sender['type'],signal,target['script'],method,loc)
            valid_connections.append(c)
        except Unsupported as err:problems.append(err.issue)
    if 'scriptProfile' in raw:scene['connections']=valid_connections
    verify_node_paths(scripts,scene,by_path,reg,problems,raw)

def touch_zones(layout,reg):
    def valid(condition,reason):
        check(condition,'TOUCH_LAYOUT','--touch-layout',reason)
    valid(isinstance(layout,dict) and set(layout)=={'version','zones'} and
          type(layout['version']) is int and layout['version']==1,'expected version 1 and zones')
    valid(isinstance(layout['zones'],list) and 1<=len(layout['zones'])<=128,'1..128 zones required')
    zones=[]
    for region in layout['zones']:
        valid(isinstance(region,dict) and set(region)=={'action','rect'},'expected action and rect')
        name=region['action'];rect=region['rect']
        valid(isinstance(name,str) and name in reg.actions,'undeclared input action '+str(name))
        valid(isinstance(rect,list) and len(rect)==4 and
              all(type(x) in (float,int) and 0<=x<=1 and math.isfinite(x) for x in rect),'normalized [x,y,width,height] required')
        l,t,w,h=rect
        valid(w>0 and h>0 and l+w<=1 and t+h<=1,'zone exceeds display')
        for previous in zones:
            x,y,a,b=previous['rect']
            valid(l>=x+a or x>=l+w or t>=y+b or y>=t+h,'ambiguous overlapping zones')
        zones.append(dict(action=name,rect=rect))
        reg.actions_used.add(name)
    reg.feature('zones','--touch-layout')
    return zones

def collect_data_files(project,scripts,scope,warnings):
    """Only linked data calls can request bytes from the staging inventory."""
    from p6_script_resources import BINARY_DATA
    declared=set((scope or {}).get('dataFiles',()))
    requested={key:'gdmini.resources.json' for key in declared}
    probes=[]
    binary=set()
    for path,script in scripts.items():
        for function in script['functions']:
            for line,call in calls(function['body']):
                if not (call.get('data_files') or call.get('link_file')) or call.get('dynamic_file') or call.get('resource_scope'):continue
                key=call['args'][0]['value']
                if call['name']=='get_file_as_bytes' or call.get('linked_data'):binary.add(key)
                if call['name']=='file_exists':probes.append((call,key))
                else:requested.setdefault(key,f'{path}:{line}')
    needed=requested.keys()|{key for _,key in probes}
    if not needed:return {}
    allowed={key:file for file in project_files(project)
             if (key:='res://'+file.relative_to(project).as_posix()) in needed}
    # A literal existence query must not publish the file's contents.
    for call,key in probes:
        call.clear()
        call.update(kind='literal',type='bool',value=key in allowed)
    result={}
    root=project.resolve()
    for key,where in sorted(requested.items()):
        if key not in allowed:
            check(not (project/key[6:]).exists(),'FILE_SCOPE',where,key,'file is excluded from project export')
            check(key not in declared,'FILE_MISSING',where,key,'declared data file does not exist')
            warnings.append(dict(code='FILE_MISSING',where=where,feature=key,
                                 detail='open returns null and get_file_as_string returns an empty string'))
            continue
        try:
            check(allowed[key].resolve()==root/key[6:],'FILE_SCOPE',where,key,'file redirects outside its project path')
            data=allowed[key].read_bytes()
            if key in binary or key.lower().endswith(BINARY_DATA):
                import base64
                result[key]=dict(base64=base64.b64encode(data).decode('ascii'),bytes=len(data))
                if key in declared:result[key]['declared']=True
                continue
            text=data.decode('utf-8-sig')
        except UnicodeDecodeError as error:
            raise Unsupported('FILE_ENCODING',where,key,'expected UTF-8 text') from error
        except OSError as error:
            raise Unsupported('FILE_READ',where,key,str(error)) from error
        check('\0' not in text,'FILE_ENCODING',where,key,'binary data containing NUL is unsupported')
        result[key]=dict(text=text,bytes=len(data))
        if key in declared:result[key]['declared']=True
    return result

def link(project,raw,events,disabled=(),layout=None,rules=None):
    reg=Registry(disabled);problems=[]
    from p6_scene_contracts import verify_capture,verify_attachments
    verify_capture(raw,events)
    # Codecs may add atlas, glyph and stream locations. A second target or
    # pruning check must start from the unmodified capture.
    raw=copy.deepcopy(raw)
    if 'resourceScope' in raw:
        from p6_script_resources import resource_scope
        raw['resourceScope']=resource_scope(raw['resourceScope'])
    if raw.get('resourceSettings'):
        from p6_script_resources import verify_loads
        verify_loads(raw,events)
    from ui_theme import promote as promote_themes
    promote_themes(raw,events)
    from ui_stylebox import promote as promote_styleboxes
    promote_styleboxes(raw,events)
    graph=dependencies(raw,events)
    owners=None
    if rules is not None:
        from packages import package_owners
        owners=package_owners({**raw,'graph':graph},rules)
        reg.feature('packages','explicit package layout')
    from translation_catalog import link_catalog
    link_catalog(raw['project'],reg)
    files=prepare(project,raw,reg,events,owners)
    reg.bind_project(raw,events)
    from saved_resources import link_slots,slot_helpers
    reg.slot_helpers=slot_helpers(events)
    reg.saved_slots=link_slots(raw,events,reg.slot_helpers)
    from p6_script_methods import table as dynamic_table
    reflected=dynamic_table(reg)
    from p6_script_reflection import table as property_table
    reflected_properties=property_table(reg)
    from class_scope import classes
    project_classes=classes(reg)
    validate_resources(raw,reg)
    for path,spec in raw.get('rectangles',{}).items():
        reg.use('RectangleShape2D',path)
        check(all(n>0 for n in spec['v']['v']),'SHAPE_SIZE',path,'positive dimensions required')
    if any(s.get('preloads') for s in raw['scripts'].values()):
        reg.feature('resources','preloaded constants')
    scenes={p:flatten(raw['scenes'],p) for p in sorted(raw['scenes'])}
    reg.index_nodes(scenes,resolve_node)
    verify_attachments(raw,reg)
    scripts=normalize(raw['scripts'],events,reg,problems)
    if not problems:
        from rpc_bindings import link as link_multiplayer
        link_multiplayer(raw,events,scripts,reg)
    if not problems:link_numbers(scripts,raw.setdefault('warnings',[]))
    try:verify_patterns(reg)
    except Unsupported as error:problems.append(error.issue)
    script_repeat='canvas_repeat' in reg.needed
    for scene in scenes.values():
        validate_scene(scene,raw,scripts,reg,problems,script_repeat=script_repeat)
    if not problems and 'tile_scenes' in reg.needed:
        from tiles import validate_scene_tiles
        validate_scene_tiles(scenes,raw,reg)
    verify_phases(scripts,scenes,reg,problems)
    verify_interpolators(reg,scripts,scenes,problems)
    for path,meta in raw['textures'].items():
        maps=meta.get('canvas')
        if maps is None:continue
        if meta.get('repeat'):reg.feature('canvas_repeat',path)
        from curves import numbers
        check(numbers(maps.get('color'),4) and numbers([maps.get('shine')],1)
              and type(maps.get('filter')) is int and 0<=maps['filter']<=6,
              'CANVAS_TEXTURE',path,'color, shininess or filter')
        if 'normal' in maps:reg.feature('canvas_normals',path)
        if ('diffuse' not in maps or 'specular' in maps or maps['filter'] or
                maps['shine']!=1 or maps['color']!=[1,1,1,1]):
            reg.feature('canvas_texture',path)
    entry=raw['project']['entry']
    project_mode=any(mid in reg.needed for mid in ('resources','project'))
    actions={}
    zones=[];pad=None
    if isinstance(layout,dict) and layout.get('version')==2:
        from touch_controls import controls
        pad=controls(layout,reg,scenes)
    elif layout is not None:zones=touch_zones(layout,reg)
    if project_mode:
        reg.feature('project','project lifecycle')
    if 'actions' in reg.needed:
        if 'gui_focus' in reg.needed:
            reg.actions_used.update(FOCUS_ACTIONS)
        if 'ui_dialog' in reg.needed:
            reg.actions_used.add('ui_close_dialog')
        from input_bindings import action_table
        actions=action_table(raw,reg.actions_used)
        if any(e['kind']=='mouse' and e['button'] in (4,5,6,7) for a in actions.values() for e in a['events']):
            reg.feature('mouse_input','mouse wheel binding')
    textures={}
    for res,meta in sorted(raw['textures'].items()):
        file,data=texture(project,res,meta)
        textures[res]={'asset':file,**{k:meta[k] for k in ('width','height','repeat') if k in meta}};files[file]=data
        if 'image_texture' in reg.needed:
            from image_files import pixel_format
            textures[res]['format']=pixel_format(data)
        if 'gradient' in meta and 'gradient_texture' in reg.needed:
            from curves import numbers
            shape=meta['gradient'].get('shape')
            check(numbers(shape,6) and shape[0] in (0,1,2,3) and shape[1] in (0,1,2),
                  'TEXTURE_GRADIENT',res,'expected LDR gradient coordinates')
            textures[res]['gradient']=meta['gradient']
        if 'gradient1d' in meta:
            textures[res]['gradient1d']=meta['gradient1d']
        if 'noise' in meta and ('noise_texture' in reg.needed or 'resources' in reg.needed):
            reg.use('NoiseTexture2D',res)
            textures[res]['noise']=meta['noise']
        if 'portable' in meta:
            reg.use('PortableCompressedTexture2D',res)
            textures[res]['portable']=meta['portable']
        if 'canvas' in meta and 'canvas_texture' in reg.needed:
            textures[res]['canvas']=meta['canvas']
    config=display_profile(raw['project']) if 'canvas' in reg.needed else raw['project']
    if config.get('pseudolocalization',{}).get('use_pseudolocalization') and 'translation' in reg.needed:
        reg.feature('translation_domains','project.godot/internationalization/pseudolocalization')
    if 'translation_domains' not in reg.needed and 'pseudolocalization' in config:
        config={k:v for k,v in config.items() if k!='pseudolocalization'}
    if config.get('texture_repeat') and 'canvas' in reg.needed:
        reg.feature('canvas_repeat','project.godot/rendering/textures/canvas_textures/default_texture_repeat')
    if 'audioBuses' in raw and ('audio' in reg.needed or 'audio_server' in reg.needed):
        from audio import bus_layout
        where='project.godot/audio/buses/default_bus_layout'
        reg.feature('audio_server',where)
        config=dict(config,audio_buses=bus_layout(raw['audioBuses'],where,reg))
    if 'storage_namespace' in config and 'user_storage' not in reg.needed:
        config={k:v for k,v in config.items() if k!='storage_namespace'}
    if config.get('physics_interpolation'):
        reg.feature('physics_interpolation','project.godot/physics/common/physics_interpolation')
    if zones:config=dict(config,zones=zones)
    if pad:config=dict(config,touch_controls=pad)
    if 'navigation_link' in reg.needed and 'navigationLinkRadius' in raw:
        config=dict(config,navigation_link_radius=raw['navigationLinkRadius'])
    if raw.get('publicSettings') and 'project_settings' in reg.needed:
        config=dict(config,public_settings=raw['publicSettings'])
    if reg.resource_settings and 'project_settings' in reg.needed:
        config=dict(config,resource_settings=sorted(reg.resource_settings.items()))
    if reg.scoped_loads:
        keys=reg.resource_scope['resources']
        linked=sorted(set(keys)|{reg.aliases.get(k,k) for k in keys})
        config=dict(config,resource_scope=dict(resources=linked,includeLinked=reg.resource_scope['includeLinked']))
    if any(k.startswith('Engine.get_version_info@') for k in reg.uses):
        config=dict(config,engine_version=sorted(reg.engine_version.items()))
    if project_classes is not None and any(k.startswith('ProjectSettings.get_global_class_list@') for k in reg.uses):
        config=dict(config,project_classes=project_classes)
    result={'schema':2,'project':config,'scene':scenes[entry],'scripts':scripts,
            'textures':textures,'rectangles':raw.get('rectangles',{}),'features':reg.plan(),'bindings':reg.uses,'graph':graph,
            'project_mode':project_mode,'autoloads':raw['autoloads'],'actions':actions,
            'aliases':raw['aliases'],'templates':scenes if project_mode else {}}
    if 'input_sensors' in reg.needed:
        from input_bindings import sensor_usage
        sensor_usage(project,reg.uses,result)
    if reg.saved_slots:
        result['saveSlots']=list(reg.saved_slots.values())
    if 'performance' in reg.needed:
        from performance import validate as validate_monitors
        validate_monitors(events)
    if 'class_database' in reg.needed:
        from class_database import catalog as class_info
        result['classDB']=class_info(reg,events)
    if 'scene_state' in reg.needed:
        from scene_state import states
        result['sceneStates']=states(raw,any(k.startswith('SceneState.get_node_property_value@') for k in reg.uses))
    if 'resource_uid' in reg.needed and raw.get('resourceUIDs'):
        result['resourceUIDs']={uid:path for uid,path in raw['resourceUIDs'].items() if path in graph}
    if 'resource_index' in reg.needed:
        result['resourceIndex']=raw.get('resourceIndex',{})
    if reflected is not None and 'script_methods' in reg.needed:result['dynamic_methods']=reflected
    if reflected_properties is not None and 'script_reflection' in reg.needed:
        result['script_reflection']=reflected_properties
        result['metadata_sites']=sorted(reg.metadata_sites)
    from member_info import attach as attach_member_info
    attach_member_info(result,raw,reg)
    if 'native_names' in reg.needed:
        # Only constructors already imported by this particular game will
        # be tagged. Keep the full ancestry for abstract ClassDB base types.
        result['native_names']={name:list(reg.lineage(name)) for name in sorted(reg.classes)}
    if 'node_duplicate' in reg.needed:
        from node_duplicate import storage
        result['duplicate']=storage(reg,raw,scenes)
    if raw.get('catalog'):
        result['catalog']=raw['catalog']
        result['bases']={s['kind']:[t for t in reg.lineage(s['kind']) if t in reg.classes and t not in (s['kind'],'Resource','Object')]
                         for s in raw['catalog'].values()}
    if raw.get('ui'):result['ui']=raw['ui']
    if any(k.startswith(('FileAccess.','DirAccess.copy_absolute@','ConfigFile.load@','ZIPReader.open@')) for k in reg.uses):
        try:result['data_files']=collect_data_files(project,scripts,reg.resource_scope,raw.setdefault('warnings',[]))
        except Unsupported as error:problems.append(error.issue)
    if raw.get('warnings'):
        warnings={tuple(sorted(w.items())):w for w in raw['warnings']}
        result['warnings']=[warnings[k] for k in sorted(warnings)]
    if 'packages' in reg.needed:result['optional']=raw['optional']
    return result,files,problems
