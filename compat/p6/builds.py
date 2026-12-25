"""Publication matrix. Never trust a payload merely because it exists."""
import base64,copy,struct,subprocess,sys,tempfile,wave,zlib
from pathlib import Path
from evidence import BASE, HOME, need, verify_archive, verify_esm, golden
from source import CACHE,extract,read,save,sha,stage,Unsupported
from cli import build_payload
from link import link

SAMPLE=HOME/'examples/island-hop'
RULES=read(SAMPLE/'islands.json')


def png_noise(w,h):
    # Deterministic high-entropy content. Filter 0, RGB8, no metadata.
    def chunk(key,payload):
        return struct.pack('>I',len(payload))+key+payload+struct.pack('>I',zlib.crc32(key+payload))
    buf=bytearray()
    state=123
    for _ in range(h):
        buf.append(0)
        for _ in range(w*3):
            state=(state*1664525+1013904223)&0xffffffff
            buf.append(state>>24)
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+
            chunk(b'IDAT',zlib.compress(buf,9))+chunk(b'IEND',b''))


def stress_fixture(dest):
    stage(SAMPLE,dest)
    reef=dest/'reef'
    (reef/'sheet.png').write_bytes(png_noise(850,560))
    scene=reef/'lagoon.tscn'
    text=scene.read_text('utf8').replace('[sub_resource type="StyleBoxFlat" id="StyleBoxFlat_hop"]',
         '[ext_resource type="Texture2D" path="res://reef/sheet.png" id="7"]\n\n[sub_resource type="StyleBoxFlat" id="StyleBoxFlat_hop"]')
    original=text.split('tile_map_data = PackedByteArray("')[1].split('"')[0]
    extra=b''.join(struct.pack('<hhhhhH',x+40,y+25,0,(x+y)%2,0,0) for y in range(41) for x in range(80))
    text=text.replace(original,base64.b64encode(base64.b64decode(original)+extra).decode())
    more=('\n[node name="Art" type="Sprite2D" parent="."]\nvisible = false\ntexture = ExtResource("7")\n'
          '\n[node name="Legend" type="Label" parent="."]\nvisible = false\ntheme_override_font_sizes/font_size = 42\n'
          'text = "Springboard   1234567890   ZYXWVUTSRQPONMLKJIHGFEDCBA"\n\n')
    scene.write_text(text.replace('[connection signal="pressed" from="Hop"',more+'[connection signal="pressed" from="Hop"'),'utf8')
    audio=reef/'signal.wav'
    with wave.open(str(audio),'rb') as wav:params=wav.getparams();frames=wav.readframes(wav.getnframes())
    with wave.open(str(audio),'wb') as wav:
        wav.setparams(params)
        wav.writeframes(frames*24)


def capture(src):
    raw,records,issues=extract(src)
    need(not issues,issues)
    return raw,records


def compile_project(src,inputs,rules):
    ir,files,issues=link(src,*inputs,rules=rules)
    need(not issues,issues)
    return ir,files


def build_one(out,compiled,rules,target,renderer='canvas2d'):
    out.mkdir(parents=True,exist_ok=False)
    build_payload(out,target,*compiled,renderer,rules)
    return verify_archive(out)


def check_budget(out,compiled,rules,main):
    try:build_one(out,compiled,dict(rules,main_budget=main-1),'douyin')
    except Unsupported as error:
        need(error.issue['code']=='PACKAGE_BUDGET' and str(main) in error.issue['feature'],error.issue)
        need(not (out/'export.zip').exists(),'archive escaped budget')
        return error.issue
    raise AssertionError('budget did not account for code and platform metadata')


def recheck(out):
    out=Path(out)
    ref=golden()
    table={}
    digests=set()
    for group,names in [('split',['module','douyin','wechat','taptap','browser','webgl2','repeat']),
                        ('single',['module','douyin','browser']),('heavy',['douyin','browser']),
                        ('prefetch',['browser']),('heavy-single',['douyin','browser'])]:
        for name in names:
            info=verify_archive(out/group/name)
            table[group+'/'+name]=info
            if group=='split':digests.add(info['digest'])
    need(len(digests)==1,'logical graph differs by host')
    need(table['split/repeat']==table['split/douyin'],'nondeterministic ZIP')
    need(table['split/douyin']['main']<table['single/douyin']['main'],'fixture has no start benefit')
    budget=read(out/'limit.json')
    size=table['split/douyin']['main']
    need(budget['code']=='PACKAGE_BUDGET' and budget['feature']==f'{size} > {size-1}' and
         not (out/'limit/export.zip').exists(),'missing strict budget failure')
    delta=table['heavy/douyin']['main']-table['split/douyin']['main']
    added=table['heavy/douyin']['total']-table['split/douyin']['total']
    need(added>1_900_000 and abs(delta)<8192,('late payload leaked',delta,added))
    # Compare file sets rather than an aggregate budget. A late sheet cannot
    # replace another file of equal size, even in the middle of an atlas job.
    def group_files(group,where='main'):
        report=read(out/group/'douyin/report/packages.json')
        return {k:x['sha256'] for k,x in report['files'].items() if x['package']==where}
    small=group_files('split')
    heavy=group_files('heavy')
    need(heavy==small,'second room changed startup assets')
    changes=[]
    for key in ('split','heavy'):
        r=read(out/key/'douyin/report/packages.json')
        late=[item for item in r['files'].values() if item['package']=='reef']
        roles={role for item in late for role in item['roles']}
        need({'texture','tiles','font','wav'}<=roles,(key,roles))
        need(any(item['path'].endswith('.png') and 'font' in item['roles'] for item in late),('glyph page',key))
        need(any(item['path'].endswith('.bin') and 'font' in item['roles'] for item in late),('glyph table',key))
        need(r['resources']['res://skiff.png']['package']=='main','shared texture not promoted')
        changes.append({role:sum(item['bytes'] for item in late if role in item['roles']) for role in sorted(roles)})
    need(all(changes[1][role]>changes[0][role] for role in ('texture','tiles','font','wav')),'missing second-stage pressure')
    need(delta==table['heavy/douyin']['code']-table['split/douyin']['code'],'unexplained startup delta')
    need(read(out/'prefetch/browser/report/linked.json')['prefetch']==['reef'],'prefetch not linked')
    n=0
    for group in ('split','single'):n+=verify_esm(out/group/'states.json',ref,group=='split')
    # A small synchronous project retains its original boot path.
    for name in ('pong','route-lab'):
        mods=read(out/'pruning'/name/'report/modules.json')
        need(not any('package' in k for k in mods),('unused loader in '+name,mods))
        bundle=(out/'pruning'/name/'payload/game.js').read_bytes()
        need(b'loadSubpackage' not in bundle and b'load_threaded_request' not in bundle,'optional I/O remains')
    for name in ('pruning/pong','pruning/route-lab','split/webgl2','split/douyin'):
        mods=read(out/name/'report/modules.json')
        need(not any('dist/'+key+'.js' in mods for key in ('noise','shader','effects','targets','line-mesh')),
             (name,'optional render or noise modules retained',mods))
    return {'packages':table,'pressure':dict(main_delta=delta,total_delta=added,identical_assets=len(small),
               late_roles=changes,main_code_delta=table['heavy/douyin']['code']-table['split/douyin']['code']),
            'event_pairs':n,'pruned':['pong','route-lab']}


def run(out):
    out=Path(out).resolve()
    out.mkdir(parents=True,exist_ok=False)
    inputs=capture(SAMPLE)
    for group,rules,targets in [('split',RULES,['module','douyin','browser','webgl2','wechat','taptap','repeat']),
                                ('single',None,['module','douyin','browser'])]:
        compiled=compile_project(SAMPLE,inputs,rules)
        for name in targets:
            target={'webgl2':'browser','repeat':'douyin'}.get(name,name)
            item=build_one(out/group/name,compiled,rules,target,'webgl2' if name=='webgl2' else 'canvas2d')
            print(group,name,item['main'],item['total'],flush=True)
            if name=='douyin' and rules:
                save(out/'limit.json',check_budget(out/'limit',compiled,rules,item['main']))
        subprocess.run(['node',BASE/'replay.mjs',out/group/'module',out/group/'states.json'],cwd=HOME,check=True,timeout=55)
    with tempfile.TemporaryDirectory(dir=CACHE,prefix='pressure-') as tmp:
        src=Path(tmp)/'project'
        stress_fixture(src)
        inputs=capture(src)
        heavy=compile_project(src,inputs,RULES)
        for name in ('douyin','browser'):build_one(out/'heavy'/name,heavy,RULES,name)
        prefetch=copy.deepcopy(RULES)
        prefetch['packages'][0]['prefetch']='first_present'
        build_one(out/'prefetch/browser',heavy,prefetch,'browser')
        heavy_single=compile_project(src,inputs,None)
        for name in ('douyin','browser'):build_one(out/'heavy-single'/name,heavy_single,None,name)
    for key,src in [('pong',HOME/'compat/fixtures/godot-demo-projects/2d/pong'),('route-lab',HOME/'examples/route-lab')]:
        inputs=capture(src)
        ir,files=compile_project(src,inputs,None)
        dst=out/'pruning'/key
        dst.mkdir(parents=True)
        build_payload(dst,'douyin',ir,files)
        print(key,'pruned',flush=True)
    result=recheck(out)
    save(out/'compare.json',result)
    print('pressure',result['pressure'])
    return result


if __name__=='__main__':
    if '--recheck' in sys.argv:
        need(read(Path(sys.argv[1])/'compare.json')==recheck(sys.argv[1]),'build evidence changed')
    else:run(sys.argv[1])
