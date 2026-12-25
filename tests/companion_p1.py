"""Replay the locked suite with the Windows tools archive and no shared SDK directory.
Offline dev dependency cache required. No editor GUI mode, no live recapture.
"""
import os,sys,tempfile,shutil,zipfile,subprocess,json
from pathlib import Path
from deliver import HOME, TOOLS, read, sha, require, files, run

def main():
    sdk=read(HOME/'records/p1/sdk.json')
    tools=HOME/'GDMini-4.8-P0-P1-tools-win64.zip'
    if not tools.exists():tools=HOME/'GDMini-4.8-tools-win64.zip'
    expected='7f1f10de3580f924dc02c8e66f11bde4e711e0cba65f9fa665dbaabfe2fb307f'
    require(sha(tools.read_bytes())==expected,'Unexpected Windows companion')
    pin=read(HOME/'compat/baseline.lock.json')['digest']
    output=Path(sys.argv[1]).resolve()
    require(not output.exists(),'Choose a new output path')
    with tempfile.TemporaryDirectory(prefix='p1-replay-',dir=HOME.parent) as tmp:
        root=Path(tmp)
        with zipfile.ZipFile(tools,'r') as z:
            require(z.testzip() is None,'tools archive CRC')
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
        live=HOME/'records/p1/ci/compat/summary.json'
        if live.is_file():
            evidence.update(live_and_locked_results_identical=read(live)==data,
                            summary_sha256=sha((output/'summary.json').read_bytes()))
        (output/'isolated.json').write_text(json.dumps(evidence,indent=2)+'\n','utf8',newline='\n')

if __name__=='__main__':
    main()
