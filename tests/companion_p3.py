"""Replay the locked suite with the Windows tools archive and no shared SDK directory.
Offline dev dependency cache required. No editor GUI mode, no live recapture.
"""
import os,sys,tempfile,shutil,zipfile,subprocess,json
from pathlib import Path
from deliver import HOME, TOOLS, read, sha, require, files, run

def main():
    sdk=read(HOME/'records/p3/sdk.json')
    receipt=read(HOME/'records/p3/tools.json')
    tools=HOME/'GDMini-4.8-P2-tools-win64.zip'
    expected=receipt['sha256']
    require(receipt['archive']==tools.name and receipt['protocol']==3,'wrong tool generation')
    require(sha(tools.read_bytes())==expected,'Unexpected Windows companion')
    pin=read(HOME/'compat/baseline.lock.json')['digest']
    output=Path(sys.argv[1]).resolve()
    require(not output.exists(),'Choose a new output path')
    with tempfile.TemporaryDirectory(prefix='p3-replay-',dir=HOME.parent) as tmp:
        root=Path(tmp)
        with zipfile.ZipFile(tools,'r') as z:
            require(z.testzip() is None,'tools archive CRC')
            require(set(z.namelist())=={'GDMini/'+k for k in receipt['manifest']}|{'GDMini/TOOL-SHA256SUMS'},'unlisted files')
            for key,h in receipt['manifest'].items():
                require(sha(z.read('GDMini/'+key))==h and (root/'GDMini'/key).resolve().is_relative_to(root/'GDMini'),key)
            z.extractall(root)
        wd=root/'GDMini'
        def copy(p):
            rel=p.relative_to(HOME)
            dest=wd/rel
            require(not dest.exists(),rel)
            dest.parent.mkdir(exist_ok=True,parents=True)
            shutil.copyfile(p,dest)
        for name,h in sdk['files'].items():
            require(sha((HOME/name).read_bytes())==h,name)
            if not name.startswith('dist/'):copy(HOME/name)
        for name in ('compat','tests'):
            for p in files(HOME/name):
                if (HOME/'compat/golden') in p.parents and pin not in p.parts:continue
                copy(p)
        env=dict(os.environ,PYTHONPATH='',NODE_PATH='',NODE_OPTIONS='',PYTHONUTF8='1',CI='true',
                 GDMINI_TOOLS=str(wd/'.local'))
        env.pop('PW_CORE',None)
        npm=shutil.which('npm.cmd') or shutil.which('npm')
        run([npm,'ci','--offline','--ignore-scripts','--no-audit','--no-fund','--cache',
             str(TOOLS/'compat-npm')],wd/'compat',env)
        run([npm,'run','build'],wd,env)
        for name,h in sdk['files'].items():
            require(sha((wd/name).read_bytes())==h,name)
        print('Windows companion, isolated compiler and SDK match',sdk['frozen'],flush=True)
        subprocess.run([sys.executable,'-X','utf8','compat/run.py','verify','--out',output],
                       check=True,cwd=wd,env=env,timeout=1800)
        data=read(output/'summary.json')
        require(data['passed'] and data['baseline']==pin and data['sdk']==sdk['frozen'],'incorrect replay')
        require(all(s['passed'] for s in data['cases'].values()),'unsuccessful case')
        evidence=dict(passed=True,sdk=sdk['frozen'],baseline=pin,tools_sha256=expected,profile='locked-reference',
                      new_directory=True,original_reference_recaptured=False,coverage=data['coverage'],
                      browser_builds={k:read(output/'data'/k/'build.json')['archive'] for k in data['cases']})
        (output/'isolated.json').write_text(json.dumps(evidence,indent=2)+'\n','utf8',newline='\n')
        if (HOME/'records/p3/ci/compat/summary.json').is_file():compare(output)


def compare(output):
    evidence=read(output/'isolated.json')
    data=read(output/'summary.json')
    live=HOME/'records/p3/ci/compat/summary.json'
    require(evidence['passed'] and evidence['new_directory'] and data['passed'] and
            evidence['sdk']==data['sdk']==read(HOME/'records/p3/sdk.json')['frozen'] and
            evidence['tools_sha256']==read(HOME/'records/p3/tools.json')['sha256'] and
            evidence['baseline']==data['baseline']==read(HOME/'compat/baseline.lock.json')['digest'],'stale proof')
    evidence.update(live_and_locked_results_identical=read(live)==data,
                    summary_sha256=sha((output/'summary.json').read_bytes()))
    require(evidence['live_and_locked_results_identical'] and sha(live.read_bytes())==evidence['summary_sha256'],
            'isolated metrics differ')
    require(evidence['browser_builds']=={k:read(live.parent/'data'/k/'build.json')['archive'] for k in data['cases']}
            =={k:read(output/'data'/k/'build.json')['archive'] for k in data['cases']},'different exports')
    (HOME/'records/p3/locked-replay.json').write_text(json.dumps(evidence,indent=2)+'\n','utf8',newline='\n')
    print('PASS identical summaries,',len(evidence['browser_builds']),'matching browser builds')


if __name__=='__main__':
    if sys.argv[1:2]==['--compare']:compare(Path(sys.argv[2]).resolve())
    else:main()
