"""Run the local GDMini compatibility gates. No uploads, servers or silent baseline rewrites."""
import argparse, json, shutil, sys, traceback, datetime
from suite import HERE, HOME, CACHE, PIN, discover, require, read, save, sha, fingerprint, schedule, toolcheck
from pathlib import Path
import baseline
import javascript
import official
from checks import measure, regression, load_trace
from behavior import compare_behavior
from obligations import obligations, coverage
from reports import show


def compare_case(s,folder,locked=None):
    ref=folder/'official'
    js=folder/'js'
    by_event='behavior' in s
    compare=compare_behavior if by_event else measure
    # These shape checks apply only to the recording plan of each controlled
    # replay. The offline session comparator never expects matching frame counts.
    if by_event:
        load_trace(schedule(s,reference=True),ref,official=True,check_expected=True)
        load_trace(s,js,check_expected=True)
        require(read(js/'environment.json')['observerVerified'] is True,'observer parity missing')
        if 'fault' in s:
            load_trace(s,folder/'fault')
        if locked:
            require(read(locked/'js/environment.json')==read(js/'environment.json'),'JS environment changed')
    r=dict(mode='事件片段' if by_event else '固定回放')
    r['compatibility']=compare(s,ref,js,folder/'diff-js')
    if 'fault' in s:
        r['injection']=compare(s,ref,folder/'fault',folder/'diff-fault',fault=True)
    if locked:
        previous=locked/'js'
        if by_event:
            # Never let an exact local frame index become a cross-session requirement.
            r['regression']=compare_behavior(s,previous,js,folder/'same-backend',regression=True)
        else:
            r['regression']=regression(s,previous,js,folder/'same-backend')
        changed=[]
        for f in (locked/'official').iterdir():
            if not (ref/f.name).exists() or sha((ref/f.name).read_bytes())!=sha(f.read_bytes()):
                changed.append(f.name)
        r['reference']=dict(passed=not changed,changed=changed)
    r['passed']=all(q['passed'] for key,q in r.items() if key!='mode')
    return r


def include(s,cache,dest,prior):
    if prior:
        shutil.copytree(prior,dest)
        return
    params=schedule(s,reference=True)
    # The same input path and reference timing profile produce a single
    # independent Godot recording across different JS presentation schedules.
    key=fingerprint({k:v for k,v in params.items() if k not in ('name','fault')})
    if key in cache:
        shutil.copytree(cache[key],dest)
    else:
        official.capture(s,dest)
        cache[key]=dest


def fail(summary,k,exc):
    summary['cases'][k]=dict(passed=False,error=str(exc)[:2600])
    print('FAIL',k,str(exc)[:400],flush=True)


def run(args):
    dst=args.out.resolve()
    require(not dst.exists(),'Use a new --out directory to preserve prior evidence')
    require(not dst.is_relative_to(baseline.GOLDEN),'Output must be separate from the accepted baselines')
    dst.mkdir(parents=True)
    data=dst/'data'
    report=dict(command=args.command,passed=False,version=PIN['editor_version'],cases={},failures={})
    try:
        cases=discover()
        rules=obligations(cases)
        origin=baseline.current(cases,rules) if args.command=='verify' else None
        if origin:report['baseline']=origin.name
        toolcheck()
        sdk=javascript.compile_engine()
        report['sdk']=sdk
        cache={}
        for group in javascript.groups(cases):
            for k,s in group.items():
                folder=data/k
                folder.mkdir(parents=True)
                try:
                    include(s,cache,folder/'official',origin/k/'official' if origin and not args.live else None)
                except Exception as exc:
                    fail(report,k,exc)
            try:
                javascript.run_group(group,data,sdk)
            except Exception as exc:
                for k in group:fail(report,k,exc)
                continue
            for k,s in group.items():
                if k in report['cases']:continue
                folder=data/k
                try:
                    if (folder/'browser-error.txt').exists():
                        raise RuntimeError((folder/'browser-error.txt').read_text('utf8'))
                    r=compare_case(s,folder,origin/k if origin else None)
                    report['cases'][k]=r
                    print('PASS' if r['passed'] else 'FAIL',k, 'events' if 'behavior' in s else 'fixed',
                          r['compatibility']['first'],flush=True)
                except Exception as exc:
                    fail(report,k,exc)
                    (folder/'traceback.txt').write_text(traceback.format_exc(),'utf8')
        require(javascript.tree_hash()[0]==sdk,'SDK changed during test')
        require(set(report['cases'])==set(cases),'incomplete run')
        cov=coverage(cases,rules,report['cases'],data)
        save(dst/'coverage.json',cov)
        report['coverage']={k:cov[k] for k in ('required','satisfied','declared','associated')}
        if cov['satisfied']!=cov['required']:
            report['failures']['coverage']=[k for k,v in cov['behaviors'].items() if not v['passed']]
        report['passed']=not report['failures'] and all(r['passed'] for r in report['cases'].values())
        if args.command=='record' and report['passed']:
            candidate=baseline.manifest(data,cases,rules)
            save(dst/'candidate.json',candidate)
            report['candidate']=fingerprint(candidate)
            print('CANDIDATE',report['candidate'])
    except Exception as exc:
        report['passed']=False
        report['failures']['infrastructure']=repr(exc)
        (dst/'traceback.txt').write_text(traceback.format_exc(),'utf8')
        print('GATE ERROR',repr(exc),flush=True)
    show(dst,report)
    print('PASS' if report['passed'] else 'FAIL',dst/'index.html')
    return 0 if report['passed'] else 1


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    ops=parser.add_subparsers(dest='command',required=True)
    for command in ['verify','record']:
        sub=ops.add_parser(command)
        sub.add_argument('--out',type=Path,default=HOME/'.work'/('compat-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')))
        if command=='verify':
            sub.add_argument('--live',action='store_true',help='Rerecord and check the official reference too')
        else:sub.set_defaults(live=True)
    ops.add_parser('list')
    ops.add_parser('audit')
    approve=ops.add_parser('approve')
    approve.add_argument('--run',required=True,type=Path)
    approve.add_argument('--digest',required=True)
    session=ops.add_parser('session')
    session.add_argument('--case',required=True)
    session.add_argument('--actual',required=True,type=Path)
    session.add_argument('--out',required=True,type=Path)
    args=parser.parse_args()
    if args.command in ('verify','record'):return run(args)
    cases=discover()
    rules=obligations(cases)
    if args.command=='list':
        print('\n'.join(k+(' [events]' if 'behavior' in s else ' [fixed]') for k,s in cases.items()))
        print(len(cases),'profiles',len(rules),'obligations')
    elif args.command=='approve':
        print(baseline.promote(args.run,cases,rules,args.digest))
    else:
        lock=baseline.current(cases,rules)
        if args.command=='session':
            args.out.mkdir(parents=True,exist_ok=False)
            try:
                s=cases[args.case]
                require('behavior' in s,'A device session must use a behavior case')
                result=compare_behavior(s,lock/args.case/'official',args.actual,args.out/'diff')
            except Exception as e:
                result=dict(passed=False,error=str(e))
            save(args.out/'result.json',result)
            print(result.get('error',result.get('timings')))
            return 0 if result['passed'] else 1
        print('VALID',lock.name,len(cases),'profiles')
    return 0

if __name__=='__main__':
    sys.exit(main())
