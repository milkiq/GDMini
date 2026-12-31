"""Place immutable resource tables before JS emission. No gameplay code in packages."""
import copy
import json
import math
import zlib
from packages import font_users, package_owners, plan_packages
from source import check, sha


_REFERENCE=object()


def _pure_value(node,path,depth=0):
    """A compact, non-executable wire format. Keys retain their Godot scalar types."""
    check(depth<=64,'PACKAGE_DATA',path,'resource value nesting exceeds 64')
    if node is None or type(node) in (str,bool):return node
    if type(node) in (float,int):
        check(abs(node)<=2**53-1 and math.isfinite(node),'PACKAGE_DATA',path,'unsafe resource number')
        return node
    if not isinstance(node,dict) or node.get('k') not in ('Array','Dictionary'):
        return _REFERENCE
    items=node.get('v')
    check(isinstance(items,list),'PACKAGE_DATA',path,'invalid collection')
    dictionary=node['k']=='Dictionary'
    result=[int(dictionary)]
    seen=set()
    for item in items:
        if dictionary:
            check(isinstance(item,(list,tuple)) and len(item)==2,'PACKAGE_DATA',path,'invalid dictionary pair')
            key,item=item
            check(type(key) in (int,bool,str) and (type(key)!=int or abs(key)<=2**53-1)
                  and (type(key),key) not in seen,'PACKAGE_DATA',path,'invalid or duplicate dictionary key')
            seen.add((type(key),key))
            result.append(key)
        child=_pure_value(item,path,depth+1)
        if child is _REFERENCE:return _REFERENCE
        result.append(child)
    return result


def _resource_table(path,spec,owner,table):
    # Keep primitive numbers, live object references and typed Godot values in
    # the linked factory. Move string/collection fields as one table, never as
    # one file per property. A small main-only record is cheaper inline.
    payload=[1]
    positions=[]
    for index,(name,value) in enumerate(spec['props']):
        if not isinstance(value,(str,dict)):continue
        encoded=_pure_value(value,path+'#'+name)
        if encoded is _REFERENCE:continue
        positions.append((index,name))
        payload.append(encoded)
    if not positions:return
    if owner=='main' and len(json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode('utf8'))<1024:
        return
    key=table(payload,[path],'resource')
    for index,(position,name) in enumerate(positions):
        spec['props'][position]=[name,{'k':'PackageValue','asset':key,'index':index}]


def package_tables(linked, files):
    """Register non-executable data with the same content and owner rules on both paths."""
    data=linked['package_data']={}
    def table(value, owners, role):
        payload=json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode('utf8')
        key='assets/'+sha(payload)+'.bin'
        files[key]=payload
        slot=data.setdefault(key,{'owners':[],'role':role})
        slot['owners']=sorted(set(slot['owners']).union(owners))
        return key
    return table


def arrange(ir, source_files, rules, target):
    if not any(f['id']=='packages' for f in ir['features']):
        check(rules is None,'PACKAGE_LINK','packages','relink with the selected package profile')
        return ir,source_files,None
    rules=rules if rules is not None else {'version':1,'packages':[]}
    # Retain a reusable linked IR for exports to another target.
    linked=copy.deepcopy(ir)
    files=dict(source_files)
    versions={}
    rows=[]
    if 'media' in rules:
        # Validate even when a game contains no eligible images or audio. Change
        # the delivery copy before cost/ownership analysis or emitting JS keys.
        package_owners(linked,rules)
        options=rules['media']
        check(not options.get('mesh_zlib'),'PACKAGE_RULE','media.mesh_zlib','requires webgl3d')
        before=sum(map(len,files.values()))
        if options.get('images'):
            from image_optimize import optimize_images
            rows+=optimize_images(linked,files,options['images'])
        if options.get('audio'):
            from audio_optimize import optimize_audio
            rows+=optimize_audio(linked,files,options['audio'])
        after=sum(map(len,files.values()))
        # Account in physical bytes even if two inputs converge on one file.
        versions=dict(before=before,after=after,saved=before-after,encodings=rows)
    table=package_tables(linked,files)
    users=font_users(linked)
    owners=None
    for path,spec in linked.get('catalog',{}).items():
        if spec['kind']=='Translation':
            spec['messages_asset']=table(spec.pop('messages'),[path],'translation')
        if spec['kind']=='Resource':
            if owners is None:owners=package_owners(linked,rules)
            _resource_table(path,spec,owners[path],table)
        if spec['kind'] in ('Curve','Curve2D','Gradient') and len(spec['points'])>16:
            spec['points_asset']=table(spec.pop('points'),[path],'curve')
        if spec['kind']=='Curve2D' and len(spec['knots'])>16:
            spec['knots_asset']=table(spec.pop('knots'),[path],'curve')
    fonts=linked.get('ui',{}).get('fonts',[])
    font_keys=[table(font,users.get(i,[]),'font') for i,font in enumerate(fonts)]
    for spec in linked.get('catalog',{}).values():
        if spec['kind']=='FontFile':
            spec['font_tables']=[font_keys[i] for i in spec.get('fontIndices',())]
    for path,scene in sorted(linked['templates'].items()):
        for node in scene['nodes']:
            for name,value in node['props']:
                if not isinstance(value,dict) or value.get('k')!='Data':continue
                # Read by key inside the scene factory, only after the group is
                # fully mounted. No eager reads from optional packages.
                role='tiles' if name in ('tile_map_data','gdmini_tilemap') else 'data'
                key=table(value.pop('v'),[path],role)
                value['asset']=key
    # Defer size limits until the JS bundle and host files are measured. The
    # editor still receives a complete breakdown if even assets alone overflow.
    manifest,physical,report=plan_packages(linked,files,rules,target,final_budgets=True)
    if fonts:linked['ui']['font_tables']=font_keys
    linked['package_manifest']=manifest
    linked['prefetch']=report['prefetch']
    report['rules']=rules
    if versions:report['media']=versions
    return linked,physical,report


def measure(report, output, members):
    """Count actual files, including the minified bundle and host metadata."""
    groups=report['packages']
    for group in groups.values():
        group['payload_bytes']=group['bytes']
        group['bytes']=0
        group['deflate_bytes']=0
        group['files']=[]
    for key,stat in sorted(members.items()):
        group=next((g for g in groups.values() if g['root'] and key.startswith(g['root'])),groups['main'])
        group['bytes']+=stat['bytes']
        group['files'].append(key)
        compressor=zlib.compressobj(level=9,wbits=-15)
        group['deflate_bytes']+=len(compressor.compress((output/key).read_bytes())+compressor.flush())
    report['payload_bytes']=report['total_bytes']
    report['members']=members
    report['total_bytes']=sum(t['bytes'] for t in groups.values())
    report['main_bytes']=groups['main']['bytes']
    report['startup_bytes']=report['main_bytes']+sum(groups[n]['bytes'] for n in report.get('startup',()))
    report['deferred_bytes']=report['total_bytes']-report['startup_bytes']
    report['deflate_bytes']=sum(t['deflate_bytes'] for t in groups.values())
    report['measured']='before-platform-compiler'
    rules=report['rules']
    limits=[('main',rules.get('main_budget'),report['main_bytes']),('total',rules.get('total_budget'),report['total_bytes'])]
    for group in rules['packages']:
        name=group['name']
        parts=report.get('mounts',{}).get(name,[name])
        limits.append((name,group.get('budget'),sum(groups.get(p,{}).get('bytes',0) for p in parts)))
    if 'startup_pack_bytes' in rules:
        capped=([name for name in groups if name!='main']
                if rules.get('strategy')=='auto' else report.get('startup',()))
        limits.extend((name,rules['startup_pack_bytes'],groups[name]['bytes']) for name in capped)
    report['budgets']=[{'name':name,'limit':limit,'bytes':size,'over':max(0,size-limit)}
                       for name,limit,size in limits if limit is not None]
    return report


def enforce(report):
    for item in report['budgets']:
        check(not item['over'],'PACKAGE_BUDGET',item['name'],str(item['bytes'])+' > '+str(item['limit']),
              'actual bytes including code and host metadata')
