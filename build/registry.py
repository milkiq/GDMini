"""Versioned API surface + semantics supplied by independent feature descriptors."""
import source as _source
from source import HOME, PIN, read, Unsupported, check
from collections import defaultdict
import re
DANGEROUS={'constructor','__proto__','prototype','__defineGetter__','__defineSetter__','__lookupGetter__','__lookupSetter__','toString','valueOf','toJSON','then','hasOwnProperty','localMatrix','globalMatrix','screenMatrix','canvasMatrix','anchorRect','clipSize','viewMatrix','drawCommands'}
DANGEROUS.update(('nativeGuiInput','managedRect','staticRectangles','gdmini_ui','gdmini_animations','gdmini_parameters'))
DANGEROUS.update(('gdmini_panel_texture','gdmini_mask','gdmini_styleboxes'))
DANGEROUS.add('gdmini_items')
DANGEROUS.add('gdmini_playback')
DANGEROUS.add('gdmini_tilemap')
DANGEROUS.update(('_getAnimationParameter','_setAnimationParameter','_playAnimationCue','gdmini_tree'))
def symbol(name,loc):
    check(isinstance(name,str) and name.isidentifier() and name not in DANGEROUS and not name.startswith('__'),'SYMBOL',loc,str(name))
    return name

def accessor(info,name,where):
    """Recognize only compiler-generated accessors of declared fields."""
    if not name.startswith('@'):return None
    match=re.fullmatch(r'@(.+)_(getter|setter)',name)
    check(match and name in info['methods'] and match[1] in info['fields'],'SCRIPT_ACCESSOR',where,name)
    return dict(name=symbol(match[1],where),mode=match[2][:3])

def manifests():
    # Top-level manifests are the frozen P4 test surface. Additive versions
    # may extend members of the same feature, never replace an existing member.
    entries={}
    for folder in (HOME/'features',HOME/'features/p5',HOME/'features/p6'):
        for p in sorted(folder.glob('*.json')):
            spec=read(p);mid=spec['id']
            check(mid==p.stem,'MANIFEST',str(p),'feature id')
            if mid not in entries:
                # A member-only feature can be activated by an existing class.
                if spec.get('members'):spec.setdefault('types',{})
                check(isinstance(spec.get('types'),dict),'MANIFEST',str(p),'types')
                entries[mid]=spec
                continue
            base=entries[mid]
            check(set(spec)<=set(('id','types','limits','requires_feature')),'MANIFEST',str(p),'extension keys')
            base.setdefault('limits',[]).extend(spec.get('limits',()))
            for owner,values in spec['types'].items():
                check(owner in base['types'],'MANIFEST',str(p),owner)
                dst=base['types'][owner]
                for kind,fields in values.items():
                    if kind=='constructible':
                        check(fields is True and kind not in dst,'MANIFEST',str(p),owner+'.'+kind)
                        # Older profiles expose some instantiable resources only as
                        # script types. ClassDB still validates the constructor.
                        dst.pop('abstract',None)
                        dst[kind]=True
                        continue
                    if kind=='writable':
                        # A later profile may add the setter to a read-only
                        # property. Reading it must retain the old dependency.
                        old=dst.get('readonly','').split()
                        for name in fields.split():
                            check(name in old and spec.get('requires_feature'),'MANIFEST',str(p),owner+'.'+name)
                            old.remove(name)
                            base.setdefault('members',{})[owner+'.'+name+'=']=spec['requires_feature']
                        dst['readonly']=' '.join(old)
                        dst['properties']=(dst.get('properties','')+' '+fields).strip()
                        continue
                    check(kind in ('methods','statics','virtuals','properties','readonly','signals') and
                          not set(fields.split()).intersection(dst.get(kind,'').split()),
                          'MANIFEST',str(p),owner+'.'+kind)
                    dst[kind]=(dst.get(kind,'')+' '+fields).strip()
                    if spec.get('requires_feature'):
                        for name in fields.split():
                            base.setdefault('members',{})[owner+'.'+name]=spec['requires_feature']
    return entries
class Registry:
    def __init__(self,disabled=()):
        api=read(_source.API)
        check(api['header']['version_full_name']==PIN['api_name'],'VERSION','ClassDB','API version')
        header=api['header']
        major,minor,patch=(header['version_'+k] for k in ('major','minor','patch'))
        status,build=header['version_status'],header['version_build']
        label=f'{major}.{minor}'+(f'.{patch}' if patch else '')
        self.engine_version=dict(major=major,minor=minor,patch=patch,status=status,build=build,
                                 hex=(major<<16)|(minor<<8)|patch,hash=PIN['commit'],timestamp=0,
                                 string=f'{label}-{status} ({build})')
        self.native={c['name']:c for c in api['classes']}
        self.variant_names=[b['name'] for b in api['builtin_classes']]
        self.variant_names.insert(self.variant_names.index('Callable'),'Object')
        self.features={};self.classes={};self.disabled=set(disabled);self.member_modules={}
        self.builtins={}
        builtin_api={c['name']+'.'+m['name']:m for c in api['builtin_classes'] for m in c.get('methods',[])}
        self.builtin_method_names=frozenset(m['name'] for m in builtin_api.values())
        self.utilities={}
        utilities={f['name']:f for f in api['utility_functions']}
        self.needed=defaultdict(set)
        self.uses={}
        self.methods={};self.static_methods={};self.regex_patterns={}
        self.attributes=defaultdict(set);self.signals=defaultdict(set)
        for mid,m in manifests().items():
            self.features[mid]=m
            self.member_modules.update(m.get('members',{}))
            static=set(m.get('static_builtins',()))
            check(static<=m.get('builtins',{}).keys() and static<=m.get('helpers',{}).keys(),
                  'MANIFEST',mid,'static builtins require a signature and a helper')
            for name,signature in m.get('builtins',{}).items():
                native=builtin_api.get(name)
                check(name not in self.builtins and native and native['hash']==signature and
                      native['is_static']==(name in static) and (not native['is_vararg'] or name in
                        ('Callable.bind','Callable.call','Callable.call_deferred','Callable.rpc','Callable.rpc_id','Signal.emit')),'MANIFEST',mid,name)
                self.builtins[name]=(mid,native)
            for name,signature in m.get('utilities',{}).items():
                native=utilities.get(name)
                check(name not in self.utilities and native and native['hash']==signature
                      and (not native['is_vararg'] or name in ('str','print','printerr','prints','min','max',
                                                               'push_error','push_warning','print_rich','printraw','printt','print_verbose')),'MANIFEST',mid,name)
                self.utilities[name]=(mid,native)
            for owner,c in m['types'].items():
                check(owner in self.native and owner not in self.classes,'MANIFEST',mid,owner)
                self.classes[owner]=(mid,c)
                record=self.native[owner]
                if c.get('constructible'):
                    check(c['constructible'] is True and record['is_instantiable'] and not c.get('abstract'),
                          'MANIFEST',mid,owner+'.constructible')
                methods={v['name']:v for v in record.get('methods',[])}
                for name in c.get('statics','').split():
                    sig=methods.get(name)
                    check(sig and sig['is_static'] and not sig['is_virtual'] and not sig['is_vararg'],
                          'MANIFEST',mid,owner+'.'+name)
                    self.static_methods[owner,name]=sig
                    # GDScript also records the static UID helpers as method
                    # binds on the engine singleton. Both use the same hash.
                    if owner=='ResourceUID':self.methods[owner,name]=sig
                for kind in ('methods','virtuals'):
                    for name in c.get(kind,'').split():
                        sig=methods.get(name)
                        check(sig and sig['is_virtual']==(kind=='virtuals') and not sig['is_static'] and
                              (not sig['is_vararg'] or (owner,name) in (('Object','call_deferred'),('Object','emit_signal'),('GDScript','new'),
                                  ('SceneTree','call_group'),('SceneTree','call_group_flags'),('Node','rpc'),('Node','rpc_id'))),
                              'MANIFEST',mid,owner+'.'+name)
                        self.methods[owner,name]=sig
                for name in (c.get('properties','')+' '+c.get('readonly','')).split():
                    check(any(x['name']==name for x in record.get('properties',[])),'MANIFEST',mid,owner+'.'+name)
                    self.attributes[owner].add(name)
                for name in c.get('signals','').split():
                    check(any(x['name']==name for x in record.get('signals',[])),'MANIFEST',mid,owner+'.'+name)
                    self.signals[owner].add(name)
        check(not self.disabled.difference(self.features),'PROFILE','--without',str(self.disabled.difference(self.features)))
    def bind_project(self,raw,events):
        from p6_script_resources import validated_settings,verified_wrappers,resource_scope
        self.closed_program='scriptProfile' in raw
        from member_info import queries
        _,self.method_queries,self.user_signal_names=queries(events)
        self.default_properties=raw.get('nativeProperties',{})
        self.missing_settings=set(raw.get('missingResourceSettings',()))
        self.resource_settings=validated_settings(raw)
        self.setting_wrappers=verified_wrappers(raw,events)
        self.resource_scope=resource_scope(raw['resourceScope']) if 'resourceScope' in raw else None
        self.scoped_loads=set()
        self.dynamic_methods=(self.resource_scope or {}).get('dynamicMethods')
        self.dynamic_properties=(self.resource_scope or {}).get('dynamicProperties')
        self.script_metadata=(self.resource_scope or {}).get('scriptMetadata',False)
        self.dynamic_classes=(self.resource_scope or {}).get('dynamicClasses')
        self.class_rows=raw.get('projectClasses',[])
        self.metadata_sites=set()
        self.scripts=raw['scripts']
        self.global_names={}
        for path,spec in self.scripts.items():
            if 'global_name' not in spec:continue
            raw_name=spec['global_name']
            name=raw_name if 'outer' in spec else symbol(raw_name,path)
            check(name not in self.native and name not in self.global_names,'SCRIPT_CLASS',path,name)
            self.global_names[name]='script:'+path
        from p6_script_inner import resolve
        self.inner_rows=resolve(self,events)
        if self.inner_rows:events=[self.typed_row(row) for row in events]
        self.scene_types={p:'PackedScene' for p in raw['scenes']}
        self.scene_types.update({p:'PortableCompressedTexture2D' if 'portable' in meta else
                                 'NoiseTexture2D' if 'noise' in meta else 'Texture2D'
                                 for p,meta in raw['textures'].items()})
        self.scene_types.update({p:'RectangleShape2D' for p in raw.get('rectangles',{})})
        self.scene_types.update({p:s['kind'] for p,s in raw.get('catalog',{}).items()})
        self.resource_scripts={p:s['script'] for p,s in raw.get('catalog',{}).items() if s.get('script') in self.scripts}
        self.aliases=raw['aliases']
        self.autoloads={}
        self.actions=raw['actions']
        self.actions_used=set()
        self.dynamic_actions=any(isinstance(op.get('method'),dict) and op['method'].get('class')=='InputMap'
            and op['method'].get('name')=='add_action' for row in events for op in row['events'])
        self.arities=defaultdict(dict)
        self.parameters=defaultdict(dict)
        self.results=defaultdict(dict)
        self.node_origins=defaultdict(list)
        # Native receivers may be supplied by a scene, a script subclass, or
        # a constructor inside a different function. Index before lowering so
        # neither source order nor the set of modules seen so far matters.
        self.node_types={s['base'] for s in self.scripts.values()}
        self.node_types.update(e['target']['t'] for row in events for e in row['events']
            if e['op']=='write_call' and e.get('function_name')=='new'
            and e.get('base',{}).get('t')=='GDScriptNativeClass' and 't' in e.get('target',{}))
        # A legacy type probe is not a source of TileMaps. Keep the old
        # closed-scene proofs and dynamic method candidates unchanged unless
        # this program can actually supply one, including via TileMap.new().
        if 'TileMap' not in self.node_types and not any(
                n.get('type')=='TileMap' for scene in raw.get('scenes',{}).values() for n in scene['nodes']):
            if legacy:=self.classes.pop('TileMap',None):
                for name in legacy[1]['methods'].split():self.methods.pop(('TileMap',name))
        # SceneTree owns the root Window; it is not a serialized scene node.
        # Its inherited Viewport API can be returned with a less specific type.
        if any(e.get('type') in ('Viewport','Window') or
               isinstance(e.get('target'),dict) and e['target'].get('t') in ('Viewport','Window')
               for row in events for e in row['events']):
            self.node_types.add('Window')
        self.scene_roots={}
        self.static_slots=defaultdict(set)
        # Godot omits assignments for null object slots. The declaration list
        # is the authority for slot count even when there is no initializer.
        for path,info in self.scripts.items():
            declared=info.get('static_vars',[])
            if declared:
                check(all(isinstance(entry,list) and len(entry)==2 and all(isinstance(v,str) for v in entry)
                          for entry in declared) and len({entry[0] for entry in declared})==len(declared),
                      'STATIC_SLOT',path,'invalid static variable declarations')
                self.static_slots[path]=set(range(len(declared)))
        self.optional=defaultdict(dict)
        self.coroutines=set()
        # Named lambdas may shadow script methods. Only a write_lambda record
        # identifies them; the display name is not a public method declaration.
        private={(r['path'],e.get('function',{}).get('serial')) for r in events
                 for e in r['events'] if e['op']=='write_lambda'}
        for row in events:
            if (row['path'],row['events'][-1].get('serial')) in private:continue
            start=row['events'][0]
            if start.get('function_name')=='@static_initializer':
                indices={e['index'] for e in row['events'] if e['op']=='write_set_static_variable'
                         and e['class'].get('m')=='class'}
                slots=self.static_slots[row['path']]
                check(all(type(i)==int for i in indices) and (indices<=slots if slots else indices==set(range(len(indices)))),
                      'STATIC_SLOT',row['path'],'initializer slot outside declaration list')
                if not slots:self.static_slots[row['path']]=indices
            types=[e['type'] for e in row['events'] if e['op']=='add_parameter']
            self.arities[row['path']][start.get('function_name')]=len(types)
            self.parameters[row['path']][start.get('function_name')]=types
            self.results[row['path']][start.get('function_name')]=start.get('return_type','Variant')
            self.optional[row['path']][start.get('function_name')]=sum(e.get('is_optional',False)
                for e in row['events'] if e['op']=='add_parameter')
            if any(e['op']=='write_await' for e in row['events']):
                self.coroutines.add((row['path'],start.get('function_name')))
        seen=set()
        for item in raw['autoloads']:
            name=symbol(item['name'],'project.godot')
            check(name not in seen and name not in self.native,'AUTOLOAD_NAME','project.godot',name)
            seen.add(name)
            path=item['path']
            script=item.get('script')
            if script:
                self.use(self.scripts[script]['base'],path,True)
            else:
                check(path in raw['scenes'],'AUTOLOAD_SCENE','project.godot',path)
                script=raw['scenes'][path]['nodes'][0].get('script')
            if item['singleton']:
                self.autoloads[name]='script:'+script if script else raw['scenes'][path]['nodes'][0]['type']
        self.autoload_nodes=seen
        if seen or raw['optional']:self.feature('project','project settings')

    def parents(self,path):
        seen=set()
        while path:
            check(path not in seen and path in self.scripts,'SCRIPT_PARENT',path,'invalid inheritance')
            seen.add(path)
            yield path
            path=self.scripts[path].get('parent')

    def signatures(self,path):
        methods={}
        for key in reversed(list(self.parents(path))):
            methods.update(self.arities[key])
        return methods

    def accepts(self,path,name,argc):
        for parent in self.parents(path):
            if name in self.arities[parent]:
                total=self.arities[parent][name]
                return total-self.optional[parent][name]<=argc<=total
        return False

    def index_nodes(self,scenes,resolve):
        """Collect every scene attachment. A single example is not a type proof."""
        self.resolve_node=resolve
        for scene in scenes.values():
            by_path={node['path']:node for node in scene['nodes']}
            for node in scene['nodes']:
                self.node_types.add(node['type'])
                if node.get('script') in self.scripts:
                    for path in self.parents(node['script']):
                        self.node_origins[path].append((by_path,node))
        for scene_path,scene in scenes.items():
            root=next((n for n in scene['nodes'] if n['path']=='.'),None)
            if root:
                source=root.get('script')
                self.scene_roots[scene_path]='script:'+source if source in self.scripts else root['type']

    def partial_path(self,path,rel):
        if not self.closed_program or not rel or rel.startswith('/'):return False
        return {self.resolve_node(nodes,node,rel) is not None
                for nodes,node in self.node_origins[path]}=={True,False}

    def node_result(self,path,rel,allow_null=False):
        if rel.startswith('/'):return None
        types=set()
        for nodes,source in self.node_origins[path]:
            result=self.resolve_node(nodes,source,rel)
            if not result and allow_null:continue
            if not result:return None
            script=result.get('script')
            ty='script:'+script if script in self.scripts else result.get('type')
            if ty not in self.classes and not (script and script in self.scripts):return None
            types.add(ty)
        return next(iter(types)) if len(types)==1 else None

    def typed_row(self,row):
        return self.inner_rows.get((row['path'],row['events'][-1].get('serial')),row)
    def script(self,t):
        return self.scripts.get(t[7:]) if t.startswith('script:') else None

    def lineage(self,t):
        if t.startswith('script:') and self.script(t):t=self.script(t)['base']
        ancestors=set()
        while t in self.native:
            check(t not in ancestors,'API_CYCLE',t,'inheritance')
            yield t; ancestors.add(t); t=self.native[t].get('inherits')
    def feature(self,k,why,stack=()):
        check(k in self.features and k not in stack,'DEPENDENCY',why,k)
        # EmptySpace2D is a fallback. A later scene or a script may select
        # PhysicsSpace2D, so its exclusion is checked on the resolved graph.
        if k!='space.empty':
            check(k not in self.disabled,'MODULE_DISABLED',why,k)
        self.needed[k].add(why)
        for dk in self.features[k]['depends']:self.feature(dk,'module '+k,(*stack,k))
    def use(self,owner,where,instantiate=False):
        check(owner in self.classes,'MISSING_CLASS',where,owner)
        mod,desc=self.classes[owner]
        check(not instantiate or (not desc.get('abstract') and 'Node' in self.lineage(owner)),'ABSTRACT',where,owner)
        self.feature(mod,where)
    def member(self,owner,name,where):
        feature=self.member_modules.get(owner+'.'+name)
        if feature:self.feature(feature,where)
    def check_popup_receiver(self,owner,name,receiver,where):
        # ClassDB declares popup visibility and geometry on Window. Only
        # embedded popups have a writable surface in the browser profile.
        if owner=='Window':
            module=self.member_modules.get('Window.'+name)
            if module in ('viewports','ui_dialog'):
                lineage=set(self.lineage(receiver))
                check('AcceptDialog' in lineage or module=='viewports' and 'Popup' in lineage,
                      'RECEIVER',where,receiver+'.'+name,'embedded dialog or popup only')
    def receivers(self,owner,name,where,argc=None):
        """Prove the member against actual reachable scripts, never a JS prototype."""
        symbol(name,where)
        if owner=='Variant':
            if argc is None:return [],None
            owner='Node'
        if owner not in self.classes or 'Node' not in self.lineage(owner):return [],None
        targets=[];types=set();incompatible=[]
        for path,s in sorted(self.scripts.items()):
            if owner not in self.lineage(s['base']):continue
            if argc is None:
                if name not in s['fields']:continue
                field=s['field_types'][name]
                types.add(self.global_names.get(field,field))
            else:
                count=self.signatures(path).get(name)
                if count is None:continue
                if argc!='reference' and not self.accepts(path,name,argc):
                    incompatible.append(path)
                    continue
            targets.append(path)
        if incompatible:
            check(targets and not any(p in self.parents(bad) for p in targets for bad in incompatible),
                  'SCRIPT_ARITY',where,owner+'.'+name)
        if argc is None and targets:
            check(len(types)==1 and next(iter(types)) not in ('','Nil'),
                  'AMBIGUOUS_FIELD',where,owner+'.'+name)
        return targets,next(iter(types),None)
    def field_owners(self,owner,name):
        # A child inherits the property from its declaring class. Import
        # only that class, and only if a concrete subtype is in this program.
        if owner=='Variant':owner='Node'
        if owner not in self.classes or 'Node' not in self.lineage(owner):return []
        candidates=self.node_types|{'Window'} if owner in ('Viewport','Window') else self.node_types
        return sorted({base for t in candidates if t in self.classes and owner in self.lineage(t)
                       for base in self.lineage(t) if base in self.classes and owner in self.lineage(base)
                       and name in self.attributes[base]})
    def native_properties(self,owner,name,where,write):
        """A Node-typed receiver may be an instance of several native subclasses.
        Accept only registered properties sharing one type, and guard the actual
        object against that finite class list in the generated program.
        """
        if ',' in owner:
            candidates=owner.split(',')
            if not all(t in self.native and 'Resource' in self.lineage(t) for t in candidates):return [],None
            owners=[t for t in candidates if t in self.classes and name in self.attributes[t]]
        else:
            owners=self.field_owners(owner,name)
        if write:
            owners=[t for t in owners if name not in self.classes[t][1].get('readonly','').split()]
        if not owners:return [],None
        types={self.prop(t,name,where,write) for t in owners}
        if len(types)>1 and owner=='Variant':return owners,'Variant'
        check(len(types)==1,'AMBIGUOUS_FIELD',where,owner+'.'+name)
        return owners,types.pop()
    def native_methods(self,owner,name,argc,where):
        """Resolve a dynamically-typed native method call against registered classes."""
        if owner not in ('Variant','Object','Node') and owner not in self.classes:return [],'Variant'
        owners=[]
        returns=set()
        for (cls,mname),sig in sorted(self.methods.items()):
            if mname!=name or sig.get('is_virtual') or sig.get('is_static'):continue
            if cls not in self.classes:continue
            if owner not in ('Variant','Object') and owner not in self.lineage(cls):continue
            params=sig.get('arguments',[])
            required=sum('default_value' not in p for p in params)
            if not (required<=argc and (sig.get('is_vararg') or argc<=len(params))):continue
            # Only include concrete/used runtime classes (avoid abstract or unrelated singletons).
            if self.classes[cls][1].get('abstract') and cls not in ('CanvasItem','Control','BaseButton','Node2D','Tween'):
                continue
            owners.append(cls)
            returns.add(sig.get('return_value',{}).get('type','Nil'))
        if not owners:return [],'Variant'
        for cls in owners:
            self.use(cls,where)
            self.member(cls,name,where)
        ret=next(iter(returns)) if len(returns)==1 else 'Variant'
        return owners,ret
    def native_signals(self,owner,name,where):
        if owner not in ('Variant','Object','Node') and owner not in self.classes:return [],None
        owners=[]
        arities=set()
        for cls,sigs in sorted(self.signals.items()):
            if name not in sigs or cls not in self.classes:continue
            if owner not in ('Variant','Object') and owner not in self.lineage(cls):continue
            spec=next(p for p in self.native[cls]['signals'] if p['name']==name)
            owners.append(cls)
            arities.add(len(spec.get('arguments',[])))
        if not owners:return [],None
        for cls in owners:
            self.use(cls,where)
            self.member(cls,name,where)
        return owners,next(iter(arities)) if len(arities)==1 else 0
    def signal_receivers(self,owner,name,where):
        if owner=='Variant':owner='Node'
        if owner not in self.classes or 'Node' not in self.lineage(owner):return [],None
        candidates={p:s['signal_arity'][name] for p,s in sorted(self.scripts.items())
                    if owner in self.lineage(s['base']) and name in s.get('signal_arity',{})}
        if not candidates:return [],None
        check(len(set(candidates.values()))==1,'AMBIGUOUS_SIGNAL',where,owner+'.'+name)
        return list(candidates),next(iter(candidates.values()))
    def prop(self,owner,name,where,write=False):
        script=self.script(owner)
        if script and name in script['fields']:
            ty=script['field_types'][name]
            return self.global_names.get(ty,ty or 'Variant')
        for t in self.lineage(owner):
            # AudioListener2D exposes current through _get_property_list(),
            # so ClassDB's static properties omit this scene/script field.
            if t=='AudioListener2D' and name=='current':
                self.use(t,where)
                return 'bool'
            # Inspector fields provided by Bone2D and Skeleton2D via _get_property_list().
            if t=='Bone2D' and name in ('auto_calculate_length_and_angle','length','bone_angle','default_length'):
                self.use(t,where)
                return 'bool' if name=='auto_calculate_length_and_angle' else 'float'
            if t=='Skeleton2D' and name=='modification_stack':
                self.use('SkeletonModificationStack2D',where)
                return 'SkeletonModificationStack2D'
            if name in self.attributes[t]:
                self.check_popup_receiver(t,name,owner,where)
                self.use(t,where)
                self.member(t,name,where)
                if write:self.member(t,name+'=',where)
                if t=='CanvasItem' and name in ('modulate','self_modulate'):self.feature('tint',where)
                if write and t=='Window' and name=='size' and {'Popup','AcceptDialog'} & set(self.lineage(owner)):
                    self.feature('ui_dialog' if 'AcceptDialog' in self.lineage(owner) else 'ui_popup_menu',where)
                else:
                    check(not write or name not in self.classes[t][1].get('readonly','').split(),'READ_ONLY',where,t+'.'+name)
                spec=next(p for p in self.native[t]['properties'] if p['name']==name)
                declared=spec['type']
                getter=self.methods.get((t,spec.get('getter')))
                if getter and not write and declared=='Array':
                    result=getter.get('return_value',{}).get('type','')
                    from p6_script_collections import PACKED
                    if result in PACKED:return result
                # A resource picker may enumerate a base and all of its
                # concrete subclasses. The native getter is the effective
                # read type when it is itself one of those choices.
                if getter and not write and ',' in declared:
                    result=getter.get('return_value',{}).get('type','')
                    choices=declared.split(',')
                    if (result in choices and result in self.classes and 'Resource' in self.lineage(result)
                            and all(result in self.lineage(t) for t in choices)):
                        return result
                # Some read-only object properties are typed as Node even
                # though their native getter guarantees a subclass (root).
                if getter and not write and declared in self.native:
                    result=getter.get('return_value',{}).get('type','')
                    if declared in self.lineage(result):return result
                return declared
        raise Unsupported('MISSING_PROPERTY',where,owner+'.'+name)
    def signal(self,owner,name,where,optional=False):
        script=self.script(owner)
        if script and name in script['signal_arity']:
            return script['signal_arity'][name]
        for t in self.lineage(owner):
            if name in self.signals[t]:
                self.check_popup_receiver(t,name,owner,where)
                self.use(t,where)
                self.member(t,name,where)
                if (t,name)==('Control','gui_input'):self.feature('touch',where)
                return len(next(p for p in self.native[t]['signals'] if p['name']==name).get('arguments',[]))
        if optional:return None
        raise Unsupported('MISSING_SIGNAL',where,owner+'.'+name)
    def check_listener(self,sender,signal,script,method,where,required=None):
        # Use the same ClassDB declaration for editor connections and GDScript
        # connect(). A typed node argument cannot be sent to e.g. an int slot.
        owner=next((t for t in self.lineage(sender) if signal in self.signals[t]),None)
        if not owner:return
        supplied=next(p for p in self.native[owner]['signals'] if p['name']==signal).get('arguments',[])
        if required is None:
            path=next(p for p in self.parents(script) if method in self.parameters[p])
            required=self.parameters[path][method]
        for actual,formal in zip(supplied,required):
            if 'Node' in self.lineage(actual['type']):
                check(formal=='Variant' or formal in self.lineage(actual['type']),
                      'CONNECTION_TYPE',where,method,actual['type']+' -> '+formal)
    def utility(self,name,argc,where):
        check(name in self.utilities,'MISSING_UTILITY',where,name)
        mid,sig=self.utilities[name]
        check(sig['is_vararg'] or len(sig.get('arguments',[]))==argc,'ARGC',where,name)
        self.feature(mid,where)
        key='@GlobalScope.'+name+'@'+str(sig['hash'])
        self.uses[key]=dict(owner='@GlobalScope',name=name,kind='utility',hash=sig['hash'])
        return sig.get('return_type','Nil')
    def builtin(self,owner,name,args,where,*,static=False):
        key=owner+'.'+name
        check(key in self.builtins,'BUILTIN_METHOD',where,key)
        module,desc=self.builtins[key]
        check(desc['is_static']==static,'BUILTIN_RECEIVER',where,key)
        self.feature(module,where)
        params=desc.get('arguments',[])
        check(desc['is_vararg'] or (sum('default_value' not in a for a in params)<=len(args)<=len(params)
                and all(p['type'] in (arg['type'],'Variant') or arg['type']=='Variant' or
                      p['type']=='float' and arg['type']=='int' or
                      {p['type'],arg['type']}=={'String','StringName'} or
                      p['type'] in ('Array','Dictionary') and arg['type'].startswith(p['type']+'[')
                      for arg,p in zip(args,params))),
              'BUILTIN_ARGS',where,key)
        link=key+'@'+str(desc['hash'])
        self.uses[link]={'owner':owner,'name':name,'kind':'builtin','hash':desc['hash']}
        return link,desc.get('return_type','Nil')
    def method(self,desc,argc,where):
        owner=desc['class'];name=desc['name']
        key=owner+'.'+name
        sig=self.methods.get((owner,name))
        check(sig and not sig['is_virtual'],'MISSING_METHOD',where,key,'implement and test the class method before enabling it')
        expected=sig.get('arguments',[])
        check(desc['signature']==sig['hash'] and desc['argc']==len(expected),'SIGNATURE',where,key)
        required=sum('default_value' not in a for a in expected)
        check(required<=argc and (sig['is_vararg'] or argc<=len(expected)),'ARGC',where,key)
        self.use(owner,where)
        self.member(owner,name,where)
        link=key+'@'+str(sig['hash'])
        self.uses[link]={'owner':owner,'name':name,'kind':'instance','hash':sig['hash'],'required':required,'maximum':None if sig['is_vararg'] else len(expected)}
        return link
    def verify_script(self,path,info):
        check(set(info.get('statics',()))<=set(info['methods']),'STATIC_METHOD',path,'missing method declaration')
        check('_static_init' not in info.get('statics',()),'STATIC_INIT',path,'custom initialization order')
        check(set(info['signals'])==set(info.get('signal_arity',{})),'SCRIPT_SIGNAL',path,'missing arity')
        self.use(info['base'],path)
        for name in info['fields']+info['signals']:
            symbol(name,path)
        for name in info['methods']:
            if name=='_notification':
                check(self.accepts(path,name,1),'ARGC',path,name)
                self.feature('notifications',path)
                if 'CanvasItem' in self.lineage(info['base']):
                    self.feature('canvas_notifications',path)
            prop=accessor(info,name,path)
            if prop:
                check(self.signatures(path).get(name)==(1 if prop['mode']=='set' else 0),
                      'SCRIPT_ACCESSOR',path,name)
                continue
            symbol(name,path)
            for parent in self.lineage(info['base']):
                sig=next((m for m in self.native[parent].get('methods',[]) if m['name']==name),None)
                if sig is not None:
                    if (parent,name)==('Object','is_class'):
                        check(self.accepts(path,name,1) and (path,name) not in self.coroutines and
                              self.results[path].get(name,'bool') in ('bool','Variant'),
                              'UNSUPPORTED_OVERRIDE',path,parent+'.'+name)
                        break
                    check((parent,name) in self.methods and sig['is_virtual'],'UNSUPPORTED_OVERRIDE',path,parent+'.'+name)
                    self.use(parent,path)
                    self.member(parent,name,path)
                    break
    def plan(self):
        result=[];done=set()
        def provider(mid):
            return 'physics' if mid=='space.empty' and 'physics' in self.needed else mid
        def add(k):
            k=provider(k)
            if k in done:return
            check(k not in self.disabled,'MODULE_DISABLED','resolved dependencies',k)
            deps=list(dict.fromkeys(map(provider,self.features[k]['depends'])))
            for dep in deps:add(dep)
            done.add(k)
            f=self.features[k]
            limits=f.get('limits',[])
            if k=='timeline' and 'timeline_events' in self.needed:
                limits=['See timeline_events for editable 2D animation tracks, playback and limits.']
            if 'physics' in self.needed and k in ('character','areas'):
                limits=['See linked physics provider for contact and shape limits.']
            result.append(dict(id=k,requires=deps,services=f.get('services',{}),why=sorted(self.needed[k]),limits=limits))
        for k in sorted(self.needed):add(k)
        return result
