"""TDD for adding a normal bound method. All SDK edits are made in a disposable candidate.
Run after npm ci with the same tool set used for release.json.
"""
from pathlib import Path
import sys,os,shutil,subprocess,json,tempfile,difflib
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME,CACHE,save,read,sha
from cli import tree_hash
from dual import oracle,dual
PROJECTS=HOME/'tests/extension'
def verify():
    base,inventory=tree_hash()
    recorded=(HOME/'records/release.json',HOME/'records/p1/sdk.json',HOME/'records/p2/sdk.json',HOME/'records/p3/sdk.json',HOME/'records/p4/sdk.json')
    assert any(p.is_file() and base==read(p)['frozen'] for p in recorded),'Use a locked SDK or run the development suite.'
    out=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else HOME/'records/p4/extension'
    out.mkdir(parents=True,exist_ok=True)
    inputs={p:sha(p.read_bytes()) for p in PROJECTS.rglob('*') if p.is_file() and '.godot' not in p.parts}
    probes={
       'origin':oracle(1,('.','position.x',4),('.','position.y',15)),
       'scaled':oracle(3,('Pivot/Leaf','position.x',14),('Pivot/Leaf','position.y',-6),
                       ('Pivot/Leaf','global_position.x',92),('Pivot/Leaf','global_position.y',-16))}
    report={'baseline':base,'rejected':{},'accepted':{}}
    with tempfile.TemporaryDirectory(dir=HOME.parent,prefix='gdmini-method-') as t:
        sdk=Path(t)/'sdk'
        for name,h in inventory.items():
            q=sdk/name;q.parent.mkdir(exist_ok=True,parents=True)
            shutil.copyfile(HOME/name,q)
        env=dict(os.environ,GDMINI_TOOLS=str(CACHE),PYTHONUTF8='1',NODE_PATH='',PYTHONPATH='')
        def run(cmd,code=0):
            p=subprocess.run(cmd,cwd=sdk,env=env,capture_output=True,timeout=140)
            log=(p.stdout+p.stderr).decode('utf8','replace')
            if p.returncode!=code:raise RuntimeError(log[-1600:])
            return p.stdout.decode('utf8')
        def build(name,phase,code):
            path=sdk/(phase+'-'+name)
            run([sys.executable,'-X','utf8','build/cli.py',PROJECTS/name,'--target','module','--out',path],code)
            return path,read(path/'report/result.json')
        for name in probes:
            path,details=build(name,'before',2)
            assert details['toolchain']==base and not (path/'payload').exists() and not (path/'export.zip').exists()
            assert [i['feature'] for i in details['issues'] if i['code']=='MISSING_METHOD']==['Node2D.global_translate']
            report['rejected'][name]=details['issues']
            print('REJECT',name,details['issues'][0]['where'],flush=True)
        # The only two source edits. Never rewrite a game or special-case the emitter.
        canvas=sdk/'engine/canvas.ts'
        text=canvas.read_text('utf8')
        marker='  translate(offset:Vector2)'
        assert text.count(marker)==1
        canvas.write_text(text.replace(marker,'  global_translate(offset:Vector2){this.global_position=this.global_position.plus(offset)}\n'+marker),'utf8',newline='\n')
        feature=sdk/'features/canvas.json'
        desc=read(feature)
        desc['types']['Node2D']['methods']+=' global_translate'
        save(feature,desc)
        # Save a unified diff for audit. Build and test only the temporary copy.
        patch=''
        for file in [canvas,feature]:
            name=file.relative_to(sdk).as_posix()
            patch+=''.join(difflib.unified_diff((HOME/name).read_text('utf8').splitlines(True),
                                                file.read_text('utf8').splitlines(True),'a/'+name,'b/'+name))
        run([shutil.which('npm.cmd') or 'npm','ci','--offline','--ignore-scripts','--no-audit','--no-fund',
             '--cache',os.environ.get('GDMINI_NPM_CACHE',str(CACHE/'npm-cache'))])
        run([shutil.which('npm.cmd') or 'npm','run','build'])
        candidate={name:sha((sdk/name).read_bytes()) for name in inventory}
        changed=sorted(k for k,h in inventory.items() if h!=candidate[k])
        assert changed==['dist/canvas.d.ts','dist/canvas.js','engine/canvas.ts','features/canvas.json'],changed
        report['source_changes']=[k for k in changed if not k.startswith('dist/')]
        report['rebuilt_changes']=[k for k in changed if k.startswith('dist/')]
        stamp=sha(json.dumps(candidate,sort_keys=True).encode())
        report['candidate']=stamp
        for name,query in probes.items():
            path,r=build(name,'candidate',0)
            assert r['toolchain']==stamp and not r['issues']
            body=(path/'report/generated.mjs').read_text('utf8')
            assert '.global_translate(' in body
            binding=next(k for k in r['bindings'] if k.startswith('Node2D.global_translate@'))
            obs=dual(PROJECTS/name,path/'payload/game.mjs',query)
            report['accepted'][name]={'binding':binding,'archive':r['archive'],'observations':obs,
               'call':[line.strip() for line in body.splitlines() if '.global_translate(' in line]}
            print('MATCH',name,obs,flush=True)
        shutil.copyfile(PROJECTS/'consumer.mjs',sdk/'consumer.mjs')
        consumer=json.loads(run(['node','consumer.mjs']))
        assert consumer['actual']['scaled']==report['accepted']['scaled']['observations']['official']
        assert consumer['actual']['root']==report['accepted']['origin']['observations']['official']
        report['consumer']=consumer
        assert tree_hash()[0]==base and all(sha(p.read_bytes())==h for p,h in inputs.items())
        report.update(status='passed',game_edits=0,compiler_edits=0,original_sdk_unchanged=True)
        (out/'extension.patch').write_text(patch,'utf8',newline='\n')
        save(out/'extension.json',report)
        print('PASS',consumer)
if __name__=='__main__':
    if not __debug__:raise SystemExit('Assertions required')
    verify()
