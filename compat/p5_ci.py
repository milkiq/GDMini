"""P5 local CI, using a fresh output directory and an immutable engine build."""
import argparse
import datetime
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

from suite import HOME, HERE, PIN, require, save, read, sha
from cli import tree_hash
from p5_inputs import inputs as test_inputs

# Run these checks against the actual runtime. Do not use shortened --no-visual
# or --runtime-only protocols in the release gate.
SUITES={
    'values':'p5_values','loops':'loops','accessors':'p5_accessors','sprites':'sprites_export','tiles':'tiles',
    'filter':'filter','timeline':'timeline','tween':'tween','layout':'ui_layout',
    'ui':'ui_export','physics':'physics_export','pathfinding':'pathfinding_export',
    'audio':'audio','particles':'particles','materials':'material_export',
    'route':'route_export','distribution':'p5_distribution','profiles':'p5_profiles',
    'library':'library',
}
PY=[sys.executable,'-X','utf8']


def plan(out,live):
    yield 'typescript',['node','node_modules/typescript/lib/tsc.js','-p','tsconfig.json'],120
    yield 'unit',['node','tests/unit.mjs'],120
    yield 'boundaries',['node','tests/boundaries.mjs',out/'boundaries.json'],120
    yield 'guards',PY+['tests/p5_gl_guards.py'],90
    yield 'rejection',PY+['tests/p5_evidence_guards.py'],120
    yield 'retention',PY+['tests/p5_manifest_guards.py'],120
    yield 'browser-controls',['node','tests/p5_gl_browser.cjs'],120
    yield 'webgl',['node','tests/webgl.mjs',out/'webgl.json'],120
    for key,name in SUITES.items():
        extra=['--native-window'] if key in ('ui','materials') else []
        yield key,PY+['tests/'+name+'.py',out/key,*extra],1200 if key=='profiles' else 540
    yield 'bench',['node','tests/p5_bench.cjs',out/'bench','--quick'],300
    yield 'bench-replay',['node','tests/p5_bench.cjs',out/'bench','--recheck'],120
    yield 'gl',PY+[HERE/'p5_gl.py','--out',out/'gl']+(['--live'] if live else []),2100
    yield 'gl-replay',PY+[HERE/'p5_gl.py','--recheck',out/'gl'],300
    yield 'evidence',PY+[HERE/'p5_evidence.py',out],180


def run(out,live=False):
    require(__debug__ and not os.getenv('PYTHONOPTIMIZE'),'Python assertions must be enabled')
    out=out.resolve()
    out.mkdir(parents=True,exist_ok=False)
    (HOME/'.work').mkdir(exist_ok=True)
    env=dict(os.environ,CI='true',PYTHONUTF8='1',PYTHONUNBUFFERED='1')
    env.setdefault('PW_CORE',str(HERE/'node_modules/playwright-core'))
    jobs={}
    suite=ET.Element('testsuite',name='gdmini.p5')
    specs=list(plan(out,live))
    require(len({k for k,_,_ in specs})==len(specs),'duplicate job')
    fixture_pin=test_inputs()
    sdk=None
    for key,cmd,limit in specs:
        print('RUN',key,flush=True)
        start=time.monotonic()
        log=out/(key+'.txt')
        code=None
        with log.open('wb') as f:
            try:
                code=subprocess.run(cmd,cwd=HOME,env=env,stdout=f,stderr=subprocess.STDOUT,timeout=limit).returncode
                if code==0:
                    if key=='typescript':
                        sdk=tree_hash()[0]
                        save(out/'inputs.json',dict(sdk=sdk,editor=PIN['editor_version'],live=live,fixtures=fixture_pin,
                            rspuck=bool(env.get('GDMINI_RSPUCK')),jobs=[k for k,_,_ in specs]))
                    elif sdk!=tree_hash()[0]:
                        raise ValueError('SDK changed during CI, run on a fixed checkout')
                    if test_inputs()!=fixture_pin:
                        raise ValueError('Test inputs changed during CI')
            except (OSError,subprocess.TimeoutExpired,ValueError) as exc:
                f.write(('\n'+str(exc)).encode('utf8'))
                code=None
        seconds=round(time.monotonic()-start,3)
        jobs[key]=dict(passed=code==0,exit=code,seconds=seconds,log=log.name,sha256=sha(log.read_bytes()))
        test=ET.SubElement(suite,'testcase',classname='gdmini.p5',name=key,time=str(seconds))
        if code!=0:
            tail=re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]','',log.read_text('utf8','replace')[-1800:])
            ET.SubElement(test,'failure',message='See '+log.name).text=tail
            print('FAIL',key,tail[-440:],flush=True)
            if key=='typescript' or (sdk and tree_hash()[0]!=sdk) or test_inputs()!=fixture_pin:break
        else:print('PASS',key,seconds,flush=True)
        save(out/'progress.json',jobs)
    suite.set('tests',str(len(suite)))
    suite.set('failures',str(len(suite.findall('testcase/failure'))))
    ET.indent(suite)
    ET.ElementTree(suite).write(out/'junit.xml',encoding='utf-8',xml_declaration=True)
    passed=len(jobs)==len(specs) and all(s['passed'] for s in jobs.values())
    result=dict(passed=passed,sdk=sdk,live_reference=live,jobs=jobs)
    if passed:
        result['evidence_sha256']=sha((out/'evidence.json').read_bytes())
    save(out/'summary.json',result)
    print('PASS' if passed else 'FAIL',out,flush=True)
    return 0 if passed else 1


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=HOME/'.work'/('p5-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')))
    parser.add_argument('--live',action='store_true',help='Recapture all locked WebGL comparison cases in stock Godot')
    parser.add_argument('--recheck',type=Path,help='Validate the recorded results without starting an editor or browser')
    args=parser.parse_args()
    if args.recheck:
        from p5_evidence import replay
        if args.live:parser.error('offline recheck cannot use --live')
        replay(args.recheck.resolve())
    else:
        sys.exit(run(args.out,args.live))
