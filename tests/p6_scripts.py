"""Run event-slice script contracts. Build TypeScript first. No external source is fetched."""
import argparse,json,subprocess,sys
from pathlib import Path
from xml.etree import ElementTree as XML

HOME=Path(__file__).resolve().parents[1]
CASES=('script','script_language','script_resources','script_services','script_values','script_engine',
       'script_dispatch','script_reach','script_paths','script_static','script_errors','script_scope','script_methods',
       'script_variant','script_reflection','script_guard','script_templates','script_fields')
EXTERNAL=('script_plugin','script_application','script_dialogue')

def run(dest,project=None):
    if project and not (project/'project.godot').is_file():raise ValueError('Expected a local Godot project')
    if project and dest.is_relative_to(project):raise ValueError('Choose an output outside the source project')
    dest.mkdir(parents=True,exist_ok=False)
    report={}
    suite=XML.Element('testsuite',name='p6-scripts')
    for name in ('script_runtime',*CASES,*EXTERNAL):
        entry=XML.SubElement(suite,'testcase',classname='gdmini.p6',name=name)
        if name in EXTERNAL and project is None:
            XML.SubElement(entry,'skipped',message='Optional reviewed source not supplied')
            report[name]={'status':'not_run'}
            continue
        args=['node','tests/p6_script_runtime.mjs'] if name=='script_runtime' else [
            sys.executable,'-X','utf8','tests/p6_'+name+'.py',*([str(project)] if name in EXTERNAL else []),str(dest/name)]
        proc=subprocess.run(args,cwd=HOME,capture_output=True)
        log=(proc.stdout+proc.stderr).decode('utf8','replace')
        (dest/(name+'.log')).write_text(log,'utf8')
        result={'status':'pass' if not proc.returncode else 'fail'}
        if not proc.returncode and name!='script_runtime':
            evidence=json.loads((dest/name/'summary.json').read_text('utf8'))
            result.update(events=evidence['events'],guards=len(evidence.get('rejected',{})),
                          runtime_type_errors=evidence.get('runtime_type_errors',0))
        if proc.returncode:
            XML.SubElement(entry,'failure',message='Script contract failed').text=log[-2400:]
        report[name]=result
        print(name,result,flush=True)
    failed=sum(item['status']=='fail' for item in report.values())
    skipped=sum(item['status']=='not_run' for item in report.values())
    suite.attrib.update(tests=str(len(report)),failures=str(failed),skipped=str(skipped))
    XML.ElementTree(suite).write(dest/'junit.xml',encoding='utf8',xml_declaration=True)
    result=dict(status='fail' if failed else 'pass',failed=failed,not_run=skipped,cases=report)
    for key in ('events','guards','runtime_type_errors'):
        result[key]=sum(v.get(key,0) for v in report.values())
    (dest/'summary.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n','utf8')
    if failed:raise SystemExit(1)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dest',type=Path)
    parser.add_argument('--project',type=Path,help='Optional local hash-pinned source for addon contracts')
    args=parser.parse_args()
    run(args.dest.resolve(),args.project.resolve() if args.project else None)
