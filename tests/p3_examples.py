"""Publish inspectable P3 samples from unmodified projects. No test probes in a payload."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from cli import project_build,tree_hash
from source import HOME,read,save,sha
from package_contract import digest,check

def export(folder,holdout=False):
    pin=tree_hash()[0]
    check(pin==read(HOME/'records/p3/sdk.json')['frozen'],'expected frozen SDK')
    outputs={}
    projects=('transit',) if holdout else ('aim','panels','layout','sampling','cameras','follow','stack','anchors','routes')
    for case in projects:
        src=HOME/'holdout/p3' if holdout else HOME/'compat/cases'/case/'project'
        before=digest(src)
        targets=('browser','douyin','module') if case in ('aim','panels','layout','sampling','transit') else ('module',)
        results={}
        for target in targets:
            dest=folder/case/target
            info=project_build(src,dest,target)
            check(info['toolchain']==pin and info['status']=='built' and not info['issues'],info)
            results[target]=dict(archive=info['archive'],bytes=(dest/'export.zip').stat().st_size,
                     generated=sha((dest/'report/generated.mjs').read_bytes()),
                     linked=sha((dest/'report/linked.json').read_bytes()),files=info['files'])
            print(case,target,info['archive'][:12],flush=True)
        check(digest(src)==before and len({(v['linked'],v['generated']) for v in results.values()})==1,case)
        outputs[case]=results
    check(pin==tree_hash()[0],'SDK changed')
    if holdout:
        ref=read(HOME/'records/p3/holdout/transit/build.json')
        check(outputs['transit']['browser']['archive']==ref['archive'],'different holdout')
    save(HOME/'records/p3'/('transit.json' if holdout else 'examples.json'),dict(sdk=pin,examples=outputs))
    print('PASS',folder)

if __name__=='__main__':export(HOME/'artifacts/p3',sys.argv[1:]==['--holdout'])
