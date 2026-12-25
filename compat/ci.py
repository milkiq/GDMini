"""One local entry point for CI. CI never records or promotes baselines."""
import argparse
import datetime
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import re
import time
import xml.etree.ElementTree as ET

from suite import HOME, HERE, save, read, require


def run(out,live=False,p5=False,p6=False,project=None,required=(),samples=3,application=False):
    require(__debug__ and not os.getenv('PYTHONOPTIMIZE'),'Python assertions must be enabled')
    out=out.resolve()
    out.mkdir(parents=True,exist_ok=False)
    counts={}
    junit=ET.Element('testsuites')
    jobs=ET.SubElement(junit,'testsuite',name='gdmini.jobs')
    env=dict(os.environ,CI='true',PYTHONUTF8='1')
    env.setdefault('PW_CORE',str(HERE/'node_modules/playwright-core'))
    if p5 or p6:
        from p5_inputs import inputs
        fixtures=inputs()['sha256']
    def job(key,command,timeout):
        print('RUN',key,flush=True)
        start=time.monotonic()
        log=out/(key+'.txt')
        result=None
        with log.open('wb') as stream:
            try:
                result=subprocess.run(command,cwd=HOME,env=env,stdout=stream,
                                      stderr=subprocess.STDOUT,timeout=timeout).returncode
            except (OSError,subprocess.TimeoutExpired) as e:
                stream.write(str(e).encode('utf8'))
        seconds=round(time.monotonic()-start,3)
        test=ET.SubElement(jobs,'testcase',name=key,classname='gates',time=str(seconds))
        counts[key]=dict(passed=result==0,exit=result,seconds=seconds)
        if result!=0:
            tail=re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]','',log.read_text('utf8','replace')[-1800:])
            ET.SubElement(test,'failure',message='Gate failed, see '+log.name).text=tail
            print('FAIL',key,tail[-400:],flush=True)
        else:
            print('PASS',key,seconds,flush=True)
        return result==0
    py=[sys.executable,'-X','utf8']
    if job('typescript',['node','node_modules/typescript/lib/tsc.js','-p','tsconfig.json'],90):
        job('engine',['node','--test','tests/engine.test.mjs','tests/p1.test.mjs','tests/p2.test.mjs','tests/p3.test.mjs','tests/p4.test.mjs'],90)
        job('boundaries',['node','tests/boundaries.mjs',out/'boundaries.json'],90)
        job('guards',py+[HERE/'test_guards.py'],90)
        job('baseline',py+[HERE/'run.py','audit'],90)
        job('compiler',py+['tests/p1_compiler.py',out/'compiler.json'],360)
        job('projects',py+['tests/p2_export.py',out/'projects.json'],900)
        job('display',py+['tests/p3_export.py',out/'display.json'],900)
        job('interaction',py+['tests/p4_export.py',out/'interaction.json'],1200)
        # Generated JS resolves the local ESM package from inside this workspace.
        scratch=HOME/'.work'
        scratch.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=scratch,prefix='legacy-') as tmp:
            job('export',py+['tests/verify.py',Path(tmp)/'builds',out/'export'],900)
        job('compat',py+[HERE/'run.py','verify','--out',out/'compat']+(['--live'] if live else []),1800)
        xml=out/'compat/junit.xml'
        if xml.is_file():
            junit.append(ET.parse(xml).getroot())
        elif counts['compat']['passed']:
            counts['compat']['passed']=False
            ET.SubElement(jobs[-1],'failure',message='Missing compatibility results')
        if p5:
            job('p5',py+[HERE/'p5_ci.py','--out',out/'p5']+(['--live'] if live else []),7200)
            xml=out/'p5/junit.xml'
            if xml.is_file():
                junit.append(ET.parse(xml).getroot())
            elif counts['p5']['passed']:
                counts['p5']['passed']=False
                ET.SubElement(jobs[-1],'failure',message='Missing P5 results')
            if counts['p5']['passed'] and counts['compat']['passed']:
                try:
                    current=read(out/'p5/summary.json')
                    legacy=read(out/'compat/summary.json')
                    gl=read(out/'p5/gl/summary.json')
                    require(current['passed'] and legacy['passed'] and gl['passed'],'Incomplete run')
                    require(current['sdk']==legacy['sdk']==gl['sdk'],'Mixed SDK versions')
                    require(legacy['baseline']==gl['baseline'] and legacy['cases'].keys()==gl['cases'].keys(),
                            'Browser suites used different cases or baselines')
                    require(fixtures==read(out/'p5/inputs.json')['fixtures']['sha256']==inputs()['sha256'],
                            'Test inputs changed during run')
                except (OSError,KeyError,ValueError) as e:
                    counts['p5']['passed']=False
                    ET.SubElement(jobs[-1],'failure',message='Inconsistent CI reports').text=str(e)
        if p6:
            opts=['--samples',str(samples)]
            if live:opts+=['--live']
            if project:opts+=['--project',project]
            if application:opts+=['--application']
            for sdk in required:opts+=['--require-sdk',sdk]
            job('p6',py+[HERE/'p6_ci.py','--out',out/'p6',*opts],14400)
            xml=out/'p6/junit.xml'
            if xml.is_file():junit.append(ET.parse(xml).getroot())
            if counts['p6']['passed']:
                try:
                    require(xml.is_file(),'Missing P6 results')
                    current=read(out/'p6/summary.json')
                    require(current['passed'] and current['mode']['live']==live and
                            current['mode']['application']==application,'Incomplete P6 run')
                    require(fixtures==current['inputs']==inputs()['sha256'],'P6 fixture changes')
                    require(current['sdk']==read(out/'compat/summary.json')['sdk'],'Mixed SDK versions')
                    if p5:require(current['sdk']==read(out/'p5/summary.json')['sdk'],'Mixed P5 and P6 builds')
                except (OSError,KeyError,ValueError) as e:
                    counts['p6']['passed']=False
                    ET.SubElement(jobs[-1],'failure',message='Inconsistent P6 reports').text=str(e)
    for suite in list(junit):
        suite.set('tests',str(len(suite)))
        suite.set('failures',str(len(suite.findall('testcase/failure'))))
    junit.set('tests',str(len(junit.findall('.//testcase'))))
    junit.set('failures',str(len(junit.findall('.//failure'))))
    ET.indent(junit)
    ET.ElementTree(junit).write(out/'junit.xml',encoding='utf-8',xml_declaration=True)
    passed=len(counts)==11+int(p5)+int(p6) and all(v['passed'] for v in counts.values()) and not junit.findall('.//failure')
    save(out/'summary.json',dict(passed=passed,live_reference=live,jobs=counts))
    print('PASS' if passed else 'FAIL',out)
    return 0 if passed else 1


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=HOME/'.work'/('ci-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')))
    parser.add_argument('--live',action='store_true',help='Also capture Godot with a graphical context')
    parser.add_argument('--p5',action='store_true',help='Include WebGL, distribution and P5 event gates')
    parser.add_argument('--p6',action='store_true',help='Include the P6 event, package, plugin and fault suites')
    parser.add_argument('--project',type=Path,help='P6 trusted application contracts in addition to public tests')
    parser.add_argument('--application',action='store_true',help='include full private application export, input, image and package comparisons')
    parser.add_argument('--require-sdk',action='append',choices=['douyin','taptap'],default=[])
    parser.add_argument('--samples',type=int,default=3)
    args=parser.parse_args()
    if not args.p6 and (args.project or args.require_sdk or args.samples!=3):
        parser.error('--project, --require-sdk and --samples require --p6')
    if args.application and not (args.p6 and args.project and args.live):
        parser.error('--application requires --p6 --project and --live')
    if args.project and args.out.resolve().is_relative_to(args.project.resolve()):
        parser.error('choose a CI directory outside the application')
    if not 1<=args.samples<=50:parser.error('--samples must be between 1 and 50')
    sys.exit(run(args.out,args.live,args.p5,args.p6,args.project.resolve() if args.project else None,
                 args.require_sdk,args.samples,args.application))
