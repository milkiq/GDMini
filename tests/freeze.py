"""Freeze a 4.8 migration snapshot and rebuild a known held-out project in isolation."""
import sys,shutil,subprocess,traceback
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from cli import tree_hash
from source import HOME,CACHE,save,read,sha,tempfile,os
from dual import dual

def frozen_run(source,oracle,out,record):
    if record.exists() or out.exists():raise SystemExit('Evidence exists. Use the repeat test instead.')
    fingerprint,manifest=tree_hash()
    data={'frozen':fingerprint,'status':'started','files':manifest,'staged_inputs':[]}
    base=read(HOME/'baseline/first-use.json')
    data.update(experiment='known project migrated to 4.8, not a second blind test',previous_sdk=base['frozen'])
    save(record,data)
    try:
        with tempfile.TemporaryDirectory(dir=CACHE,prefix='frozen-sdk-') as d:
            sdk=Path(d)/'sdk'
            for k,h in manifest.items():
                f=sdk/k;f.parent.mkdir(parents=True,exist_ok=True)
                shutil.copyfile(HOME/k,f)
                assert sha(f.read_bytes())==h
            assert not (sdk/'tests').exists() and not (sdk/'examples').exists() and not (sdk/'holdout').exists()
            environment=dict(os.environ,GDMINI_TOOLS=str(CACHE),PYTHONUTF8='1')
            data.update(input_hashes={p.relative_to(source).as_posix():sha(p.read_bytes()) for p in source.rglob('*') if p.is_file() and '.godot' not in p.parts})
            output=out/'module'
            for target in ('module','douyin'):
                job=subprocess.run([sys.executable,'-X','utf8',sdk/'build/cli.py',source,'--target',target,'--out',out/target],
                    cwd=sdk,env=environment,capture_output=True,timeout=160)
                result=read(out/target/'report/result.json') if (out/target/'report/result.json').exists() else {}
                data['staged_inputs'].append({'target':target,'exit':job.returncode,'toolchain':result.get('toolchain'),'archive':result.get('archive'),'issues':result.get('issues',[])})
                save(record,data)
                if job.returncode:raise RuntimeError((job.stdout+job.stderr).decode('utf8','replace')[:800])
                assert result['toolchain']==fingerprint
                for k,h in manifest.items():assert sha((sdk/k).read_bytes())==h
            # The oracle is outside the project root and opened only after both builds.
            data['oracle']=dual(source,output/'payload/game.mjs',read(oracle))
            data['same_ir']=(output/'report/linked.json').read_bytes()==(out/'douyin/report/linked.json').read_bytes()
            assert data['same_ir'] and tree_hash()[0]==fingerprint
            data['same_game_files']=data['input_hashes']==base['input_hashes']
            data['same_engine_sources']=all(base['files'].get(k)==h for k,h in manifest.items() if k.startswith(('engine/','dist/','hosts/','features/')))
            data['changed_files']=sorted(k for k in set(manifest)|set(base['files']) if manifest.get(k)!=base['files'].get(k))
            data['byte_equal_to_previous']={r['target']:r['archive']==old['archive'] for r,old in zip(data['staged_inputs'],base['staged_inputs'])}
            assert data['same_game_files'] and data['same_engine_sources']
            data['status']='passed'
    except Exception as exc:
        data['status']='failed';data['error']=str(exc)[:900];raise
    finally:
        save(record,data)
        print(data['status'],fingerprint,data.get('oracle'),flush=True)
if __name__=='__main__':
    frozen_run(HOME/'holdout/game',HOME/'holdout/oracle.json',HOME/'artifacts/release',HOME/'records/release.json')
