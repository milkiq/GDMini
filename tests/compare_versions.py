"""Compare two reviewed SDK snapshots. This is optional evidence, not an SDK dependency."""
import hashlib,json,re,struct,sys
from pathlib import Path
HOME=Path(__file__).resolve().parents[1]
def load(p):return json.loads(p.read_text('utf8'))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def methods(folder):
    api=load(folder/'.local/extension_api.json')
    classes={c['name']:c for c in api['classes']}
    binds={k+'.'+m['name']:m for k,c in classes.items() for m in c.get('methods',[])}
    fwd=(folder/'build/recorder/overlay/gdscript/forwarders.gen.h').read_text('utf8')
    signatures=re.findall(r'^    ([^\n(]*?)\b(\w+)\(([^\n]*)\)(?: const)? override \{',fwd,re.M)
    return classes,binds,{key:ret+'('+args+')' for ret,key,args in signatures}
def main(old):
    legacy,oldapi,g0=methods(old)
    fresh,newapi,g1=methods(HOME)
    profile=load(HOME/'records/release.json')
    base=load(old/'records/first-use.json')
    assert profile['previous_sdk']==base['frozen'] and profile['same_engine_sources'] and profile['same_game_files']
    for root,rec in [(HOME,profile),(old,base)]:
        assert all(sha(root/k)==h for k,h in rec['files'].items())
    wanted=[];changed=[]
    for f in sorted((HOME/'features').glob('*.json')):
        for owner,typ in load(f)['types'].items():
            for method in (typ.get('methods','')+' '+typ.get('virtuals','')).split():
                key=owner+'.'+method
                wanted.append(key)
                if newapi[key].get('hash')!=oldapi[key].get('hash'):changed.append(key)
    edited={n:{'previous':g0[n],'now':g1[n]} for n in sorted(g0.keys()&g1.keys()) if g0[n]!=g1[n]}
    record={'basis':base['frozen'],'current':profile['frozen'],
      'description':'4.4.1 historical baseline and 4.8 stable current repeat. Not a fresh blind test.',
      'api':{'old_count':len(legacy),'new_count':len(fresh),'profile_methods_and_hooks':len(wanted),
        'hash_changes':changed,'exposed_private_classes':sorted(set(fresh)&{'GDScriptCodeGenerator','GDScriptByteCodeGenerator','GDScriptCompiler','GDScriptParser','GDScriptAnalyzer'}),
        'export':{key:[oldapi[key],newapi[key]] for key in ['EditorExportPlatform.export_project','EditorExportPlatformExtension._export_project']}},
      'generator':{'counts':[len(g0),len(g1)],'added':sorted(g1.keys()-g0.keys()),'removed':sorted(g0.keys()-g1.keys()),'signature_changes':edited},
      'unchanged':{k:sum(1 for p,h in profile['files'].items() if p.startswith(k+'/') and base['files'].get(p)==h) for k in ('engine','dist','features','hosts')},
      'packages':{},'same_observations':base['oracle']['generated']==profile['oracle']['generated']}
    a=old/'artifacts/first-use';b=HOME/'artifacts/release'
    obj=load(a/'module/report/linked.json');cur=load(b/'module/report/linked.json')
    left=obj['project']['background']['v'];right=cur['project']['background']['v']
    left_bytes=struct.pack('<4f',*left);right_bytes=struct.pack('<4f',*right)
    assert left_bytes==right_bytes and left!=right
    obj['project']['background']['v']=right
    assert obj==cur
    record['ir_difference']={'only_field':'project.background.v','old':left,'new':right,'float32_bytes_hex':left_bytes.hex()}
    for target,js in [('module','game.mjs'),('douyin','game.js')]:
        before=(a/target/'payload'/js).read_text('utf8')
        after=(b/target/'payload'/js).read_text('utf8')
        key=str(left[0]).removeprefix('0');new=str(right[0]).removeprefix('0')
        assert before.count(key)==3 and before.replace(key,new)==after
        for other in (a/target/'payload').iterdir():
            if other.name!=js:assert other.read_bytes()==(b/target/'payload'/other.name).read_bytes()
        record['packages'][target]={'before_js_bytes':len(before.encode()),'after_js_bytes':len(after.encode()),'only_rgb_decimal_representation':True}
    assert record['same_observations']
    (HOME/'records/version-comparison.json').write_text(json.dumps(record,indent=2)+'\n','utf8',newline='\n')
    print('PASS',record['unchanged'],len(wanted),changed,len(edited),record['packages'])
if __name__=='__main__':main(Path(sys.argv[1]).resolve())
