"""Verify the WebGL2 exporter against locked Godot fixtures, with independent GPU evidence."""
import argparse
import datetime
import math
import subprocess
import tempfile
import traceback
from pathlib import Path

import baseline
from behavior import compare_behavior
from checks import differences, equal, load_trace, verify_picks
from cli import project_build, tree_hash
from images import cross, filename, load_image, viewport
from javascript import groups
from obligations import coverage, obligations
from reports import show
from run import fail, include
from suite import HERE, HOME, PIN, capture_ids, discover, fingerprint, project, read, require, save
from suite import schedule, sha, source_info, toolcheck


RENDER_FAULTS={'clip','shift','desync','sampler','seam'}


def verify_manifest(cases, rows):
    require(cases and set(rows)==set(cases), ('missing or unexpected configurations', sorted(set(cases)^set(rows))))


def validate_trace(s, folder, *, expected=False):
    """Keep the locked Canvas2D checker intact. This reader requires an actual WebGL2 recording."""
    env=read(folder/'environment.json')
    require(env['driver']=='webgl2' and env['screen']==s['screen'] and env['dpr']==s['dpr'],
            'wrong WebGL2 environment')
    require(env.get('observerVerified') is expected, 'incorrect export/observer parity flag')
    trace={k:read(folder/(k+'.json')) for k in ('events','frames','physics')}
    frames,physics=trace['frames'],trace['physics']
    require(len(frames)==s['frames'], 'incomplete presentation trace')
    last=0
    for n,(f,tick,values) in enumerate(frames,1):
        require(type(f) is int and f==n and type(tick) is int and tick>=last, 'invalid presentation order')
        last=tick
    require(len(physics)==last, 'incomplete physics capture')
    for n,(f,tick,values) in enumerate(physics,1):
        require(type(f) is int and 1<=f<=len(frames) and type(tick) is int and tick==n, 'invalid physics order')
        low=frames[f-2][1] if f>1 else 0
        require(low<tick<=frames[f-1][1], 'step outside presentation')
    for _,_,values in frames+physics:
        require(values.keys()==s['watch'].keys(),'unexpected or missing observation')
        require(all(v is None or type(v) in (str,bool) or type(v) in (int,float) and math.isfinite(v)
                    for v in values.values()), 'invalid state sample')
    hooks={p+':'+n:arity for p,n,arity in s['signals']}
    previous=0
    for frame,tick,phase,name,args in trace['events']:
        require(type(frame) is int and 1<=frame<=len(frames) and frame>=previous and
                type(tick) is int and 0<=tick<=frames[frame-1][1] and isinstance(args,list) and
                phase in ('mount','input','process','physics') and hooks.get(name)==len(args), 'invalid signal trace')
        previous=frame
    if expected:
        require(not hooks or trace['events'],'missing signal evidence')
        for n,key,value in s['expect']:
            require(equal(value,frames[n-1][2][key],s['epsilon'].get(key,0)),('independent assertion',n,key))
    if 'behavior' in s:
        # Only the controlled runner is checked against this local input schedule.
        # Cross-device comparisons are left to the event/behavior comparator.
        commands=sorted(s.get('keys',[])+s['inputs'],key=lambda c:c['frame'])
        schedule_ms=s['times_ms']
        planned=[dict(frame=c['frame'],at_ms=schedule_ms[c['frame']-1],down=c['down'],
                      **({'code':c['code']} if 'code' in c else {})) for c in commands]
        require(equal(read(folder/'timeline.json'),dict(present_ms=schedule_ms[1:],inputs=planned)),
                'unexpected controlled clock or input schedule')
    wanted={filename(n) for n in capture_ids(s,trace['events'])}
    require(wanted=={p.name for p in folder.glob('frame-*.png')},'missing or extra image')
    verify_picks(s,folder,env)
    return trace


def validate_driver(s, folder, build, evidence):
    """A shader module in a bundle alone cannot prove that it drew the observed canvas."""
    modules=build['modules']
    require(modules.get('dist/webgl.js',0)>0 and not modules.get('dist/raster.js'),
            'wrong renderer in the exported bundle')
    modes={'export','observe'}|({'fault'} if 'fault' in s else set())
    require(set(evidence)==modes, 'missing or unexpected playback')
    width,height=viewport(s)[-2:]
    base=evidence['export']
    require(base['script']==build['files']['game.js']['sha256'],'not the exported game.js')
    require(evidence['observe']['script']!=base['script'],'observer bundle not identified')
    for mode,run in evidence.items():
        actual=folder/('fault' if mode=='fault' else 'js')
        env=read(actual/'environment.json')
        require(run['type']=='webgl2' and run['version'].startswith('WebGL 2.0') and run['renderer']
                and run['browser']==env['browser'] and run['browser']==base['browser']
                and run['renderer']==base['renderer'] and run['version']==base['version'],
                (mode,'wrong GL driver'))
        require(run['screen']==s['screen'] and run['dpr']==s['dpr'] and run['size']==[width,height],
                (mode,'wrong backing store'))
        require(run['presents']==s['frames']+1 and type(run['draws']) is int and
                run['draws']>=(1 if s['capture'] else 0),'incomplete GL presentations or no geometry')
        require(run['glError']==0 and run['contextLost'] is False,(mode,'WebGL context broken'))
        require(run['attributes'].get('preserveDrawingBuffer') is False and
                run['attributes']==base['attributes'],(mode,'unexpected WebGL context attributes'))
        require(run['picks']==env.get('picks',[]),'observer changed visible hit targets')
        mutated=mode=='fault' and s['fault']['kind'] in RENDER_FAULTS
        require(type(run['mutations']) is int and (run['mutations']>0 if mutated else run['mutations']==0),
                (mode,'injection missing or applied to a clean run'))
        require(run['images']=={p.name:sha(p.read_bytes()) for p in actual.glob('frame-*.png')},
                (mode,'captured WebGL2 canvas checksums do not match PNGs'))


def fixed(s, reference, trace, official, actual, diff, *, fault=False):
    failures=differences(s,reference,trace)
    metrics={}
    size=viewport(s)[-2:]
    ref_size=size if s.get('compare',{}).get('reference')=='native' else s['size']
    for n in s['capture']:
        file=filename(n)
        metrics[str(n)]=cross(s,load_image(official/file,ref_size),load_image(actual/file,size,True),diff/file)
    state=sorted({e['frame'] for e in failures if e['kind']!='events'})
    visual=[int(k) for k,v in metrics.items() if v['reasons']]
    mismatches=dict(state=state,events=any(e['kind']=='events' for e in failures),images=visual)
    expected=s['fault'] if fault else dict(state=[],events=False,images=[])
    first=min([e['frame'] for e in failures]+visual,default=None)
    return dict(passed=all(expected[k]==v for k,v in mismatches.items()),first=first,mismatches=mismatches,
                errors=failures,metrics=metrics,frames=len(trace['frames']),events=len(trace['events']),
                ticks=len(trace['physics']),samples=len(s['watch'])*(len(trace['frames'])+len(trace['physics'])))


def compare(s, folder, locked, sdk, diff_root=None):
    if diff_root is None:diff_root=folder
    official=folder/'official'
    files=lambda d:{p.name:sha(p.read_bytes()) for p in d.iterdir() if p.is_file() and not p.is_symlink()}
    require(files(official)==files(locked/'official'),'Godot evidence differs from the locked recording')
    reference=load_trace(schedule(s,reference=True),official,official=True,check_expected=True)
    build=read(folder/'build.json')
    require(build['toolchain']==sdk,'mixed SDK builds')
    evidence=read(folder/'driver.json')
    validate_driver(s,folder,build,evidence)
    row=dict(mode='事件片段' if 'behavior' in s else '固定回放')
    for name,side in [('compatibility','js'),('injection','fault')]:
        fault=side=='fault'
        if fault and 'fault' not in s:continue
        here=folder/side
        trace=validate_trace(s,here,expected=not fault)
        diff=diff_root/('diff-'+side)
        if 'behavior' in s:
            row[name]=compare_behavior(s,official,here,diff,fault=fault)
        else:
            row[name]=fixed(s,reference,trace,official,here,diff,fault=fault)
    row['passed']=all(row[k]['passed'] for k in ('compatibility','injection') if k in row)
    row['driver']=dict(browser=evidence['export']['browser'],renderer=evidence['export']['renderer'],
                       draws=evidence['export']['draws'],captures=len(evidence['export']['images']),
                       proof=fingerprint(evidence),build=fingerprint(build))
    return row


def execute_group(group, data, sdk):
    spec=next(iter(group.values()))
    before=source_info(spec)
    with tempfile.TemporaryDirectory(prefix='p5-webgl2-',dir=data.parent) as tmp:
        work=Path(tmp)
        info=project_build(project(spec),work,'browser',seed=spec['seed'] if spec.get('seeded') else None,
                           renderer='webgl2')
        require(info['status']=='built' and info['toolchain']==sdk,('export failed',info['issues']))
        require(source_info(spec)==before,'project changed during export')
        require(not any(k.startswith(('compat/','tests/')) for k in info['modules']),'test modules in export')
        jobs=[]
        for key,s in group.items():
            folder=data/key
            save(folder/'build.json',{k:info[k] for k in ('archive','toolchain','features','modules','bindings','files')})
            jobs.append(dict(spec=s,dest=str(folder)))
        save(work/'jobs.json',jobs)
        proc=subprocess.run(['node',HERE/'p5_browser.cjs',work,work/'jobs.json'],cwd=HOME,
                            capture_output=True,timeout=90+90*len(jobs))
        if proc.returncode and not any((data/k/'browser-error.txt').is_file() for k in group):
            raise RuntimeError((proc.stdout+proc.stderr).decode('utf8','replace')[-1800:])


def summarize(rows):
    return dict(profiles=len(rows),visual_profiles=sum(bool(r['driver']['captures']) for r in rows.values()),
                checkpoints=sum(len(r['compatibility']['metrics']) for r in rows.values()),
                controls=sum('injection' in r for r in rows.values()),
                captures=sum(r['driver']['captures'] for r in rows.values()),
                event_profiles=sum('anchors' in r['compatibility'] for r in rows.values()))


def suite():
    cases=discover()
    rules=obligations(cases)
    lock=baseline.current(cases,rules)
    return cases,rules,lock


def run(args):
    dst=args.out.resolve()
    require(not dst.exists() and not dst.is_relative_to(baseline.GOLDEN),'choose a new output outside golden/')
    data=dst/'data'
    data.mkdir(parents=True)
    report=dict(command='Godot '+PIN['editor_version']+' · Chrome WebGL2',cases={},failures={},passed=False,
                backend='webgl2',scope='subset' if args.case else 'full',live_reference=args.live)
    try:
        cases,rules,lock=suite()
        if args.case:
            require(len(set(args.case))==len(args.case) and set(args.case)<=set(cases),'unknown or duplicate case')
            cases={k:cases[k] for k in args.case}
            report['command']+=' · 局部排查'
        report['baseline']=lock.name
        toolcheck()
        require((HOME/'dist/webgl.js').is_file(),'build the SDK first (npm run build)')
        report['sdk']=sdk=tree_hash()[0]
        cache={}
        for group in groups(cases):
            for k,s in group.items():
                folder=data/k
                folder.mkdir()
                try:
                    include(s,cache,folder/'official',None if args.live else lock/k/'official')
                except Exception as exc:
                    fail(report,k,exc)
            try:
                execute_group(group,data,sdk)
            except Exception as exc:
                for k in group:fail(report,k,exc)
                continue
            for k,s in group.items():
                if k in report['cases']:continue
                folder=data/k
                try:
                    if (folder/'browser-error.txt').exists():
                        raise RuntimeError((folder/'browser-error.txt').read_text('utf8'))
                    row=compare(s,folder,lock/k,sdk)
                    report['cases'][k]=row
                    print('PASS' if row['passed'] else 'FAIL',k,row['compatibility']['first'],flush=True)
                except Exception as exc:
                    fail(report,k,exc)
                    (folder/'traceback.txt').write_text(traceback.format_exc(),'utf8')
        require(tree_hash()[0]==sdk,'SDK changed during capture')
        rows=report['cases']
        verify_manifest(cases,rows)
        if not args.case:
            cov=coverage(cases,rules,rows,data)
            save(dst/'coverage.json',cov)
            report['coverage']={k:cov[k] for k in ('required','satisfied','declared','associated')}
            if cov['satisfied']!=cov['required'] or cov['unverified']:
                report['failures']['coverage']=[k for k,v in cov['behaviors'].items() if not v['passed']]
        report['passed']=not report['failures'] and all(r['passed'] for r in rows.values())
        if report['passed']:report['counts']=summarize(rows)
    except Exception as exc:
        report['passed']=False
        report['failures']['infrastructure']=repr(exc)
        (dst/'traceback.txt').write_text(traceback.format_exc(),'utf8')
    show(dst,report)
    print('PASS' if report['passed'] else 'FAIL',report.get('counts',report['failures']),dst/'index.html')
    return 0 if report['passed'] else 1


def replay(folder):
    cases,rules,lock=suite()
    report=read(folder/'summary.json')
    require(report['backend']=='webgl2' and report['scope']=='full' and report['passed']
            and not report['failures'] and report['baseline']==lock.name,'expected a successful full WebGL2 run')
    verify_manifest(cases,report['cases'])
    rows={}
    with tempfile.TemporaryDirectory(prefix='p5-recheck-') as tmp:
        for key,s in cases.items():
            here=folder/'data'/key
            dest=Path(tmp)/key
            row=compare(s,here,lock/key,report['sdk'],dest)
            require(row==report['cases'][key] and row['passed'],('verdict changed',key))
            for mode in ('diff-js','diff-fault'):
                digests=lambda p:{f.name:sha(f.read_bytes()) for f in (p/mode).glob('*.png')}
                require(digests(here)==digests(dest),('difference image changed',key,mode))
            rows[key]=row
    cov=coverage(cases,rules,rows,folder/'data')
    require(cov==read(folder/'coverage.json') and cov['satisfied']==cov['required'] and not cov['unverified']
            and report['coverage']=={k:cov[k] for k in ('required','satisfied','declared','associated')},
            'inconsistent coverage')
    counts=summarize(rows)
    require(report['counts']==counts,'inconsistent totals')
    return counts


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path)
    parser.add_argument('--case',action='append',help='One named configuration (repeatable). Diagnostic subset only.')
    parser.add_argument('--live',action='store_true',help='Capture official Godot again and check the locked results')
    parser.add_argument('--recheck',type=Path,help='Recompute a successful full report offline')
    args=parser.parse_args()
    if args.recheck:
        if args.out or args.case or args.live:parser.error('--recheck takes no other options')
        print('PASS',replay(args.recheck.resolve()))
    else:
        if not args.out:args.out=HOME/'.work'/('p5-gl-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f'))
        raise SystemExit(run(args))
