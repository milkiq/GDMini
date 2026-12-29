"""Aggregate independent P6 spatial and lifecycle tests. Run npm run build first."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import time

TESTS = Path(__file__).resolve().parent
HOME = TESTS.parent


def commands(desktop, external):
    jobs = [('controls','p6_touch'),('geometry','p6_space'),('pressure','p6_space_pressure'),
            ('time','p6_space_time'),('groups','p6_space_groups'),
            ('contracts','p6_space_contracts'),('view','p6_space_view'),('lines','p6_space_line'),('masks','p6_space_mask')]
    if desktop:
        jobs.append(('input','p6_space_input'))
    if external:jobs.append(('camera','p6_space_camera'))
    return jobs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path,help='new evidence directory')
    parser.add_argument('--desktop',action='store_true',help='also run native Window input and GPU comparisons')
    parser.add_argument('--project',type=Path,help='also test the reviewed addons/phantom_camera from this Godot project')
    args = parser.parse_args()
    out = args.output.resolve()
    if out.is_relative_to(TESTS):
        parser.error('write evidence outside the source tests')
    out.mkdir(parents=True)
    jobs = commands(args.desktop, args.project)
    report = {'status':'running','desktop':args.desktop,'cases':{},
              'skipped':[] if args.desktop else ['input','controls.framebuffer','view.framebuffer','lines.framebuffer','masks.framebuffer']}
    if not args.project:report['skipped'].append('camera.external_plugin')

    def save():
        (out/'summary.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf8')

    def job(name,command):
        print('Testing',name,flush=True)
        start = time.monotonic()
        record = report['cases'][name] = {'status':'running'}
        save()
        try:
            proc = subprocess.run(command,cwd=HOME,capture_output=True,timeout=420)
            log = (proc.stdout+proc.stderr).decode('utf8','replace')
            (out/(name+'.log')).write_text(log,encoding='utf8')
            if proc.returncode:
                raise RuntimeError(name,proc.returncode,log[-1600:])
            if name!='host':
                data = json.loads((out/name/'summary.json').read_text('utf8'))
                if data['status']!='passed' or report.setdefault('godot',data['godot'])!=data['godot']:
                    raise RuntimeError('missing or inconsistent editor evidence',name)
                if args.desktop and name in ('lines','masks') and not all(len(data.get(k,()))==5 for k in ['canvas2d','webgl2']):
                    raise RuntimeError('missing packaged image comparison',name)
                if args.desktop and name=='view' and len(data.get('framebuffer',()))!=32:
                    raise RuntimeError('missing Camera2D framebuffer comparison',name)
                if name=='controls' and (data.get('events')!=10 or
                    set(data.get('hosts',()))!={'browser','douyin','wechat','taptap'} or
                    any(len(data.get('rows',{}).get(host,()))!=10 for host in data['hosts'])):
                    raise RuntimeError('missing physical input or exported touch observations',name)
                if args.desktop and name=='controls' and any(len(data.get(k,()))!=10 for k in ['canvas2d','webgl2']):
                    raise RuntimeError('missing browser multitouch image evidence')
                if name=='camera' and any(data.get('presentations',{}).get(str(fps),{}).get('slices')!=14
                                          for fps in (8,60,120)):
                    raise RuntimeError('missing original plugin evidence',name)
                record['evidence']=name+'/summary.json'
            record['status']='passed'
        except Exception as ex:
            record.update(status='failed',error=str(ex))
            print('FAIL',ex,flush=True)
        finally:
            record['seconds']=round(time.monotonic()-start,3)
            save()

    job('host',['node','--test',TESTS/'p6_space_pointer.mjs',TESTS/'p6_aim.test.mjs'])
    for name,script in jobs:
        extra = ['--visual'] if args.desktop and name in ('controls','lines','view','masks') else []
        if name=='camera':extra=[args.project.resolve()/'addons/phantom_camera']
        job(name,[sys.executable,'-B','-X','utf8',TESTS/(script+'.py'),out/name,*extra])
    failures = [k for k,v in report['cases'].items() if v['status']!='passed']
    report['status']='failed' if failures else 'passed'
    save()
    if failures:
        raise SystemExit('Failed cases: '+', '.join(failures))
    print('PASS',len(jobs)+1,'P6 spatial, timing, host and drawing suites')


if __name__=='__main__':
    main()
