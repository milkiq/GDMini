"""Publish inspectable P4 samples from unmodified projects. No test probes in a payload."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from cli import project_build,tree_hash
from source import HOME,read,save,sha
from package_contract import digest,check

from p4_export import verify_source,LAYOUT,FIXTURE

def export(folder):
    pin=tree_hash()[0]
    check(pin==read(HOME/'records/p4/sdk.json')['frozen'],'expected frozen SDK')
    outputs={}
    origin=verify_source()
    all_targets=('browser','douyin','module')
    targets_by_case={'original':all_targets,'zones':('browser','douyin'),'seeded':('module','browser'),
                     'passage':all_targets,'filters':('module',),'rotor':('module',),'analog':('module',),
                     'yard':all_targets}
    for case,targets in targets_by_case.items():
        if case in ('original','zones','seeded'):src=FIXTURE
        elif case=='yard':src=HOME/'holdout/p4'
        else:src=HOME/'compat/cases'/case/'project'
        before=digest(src)
        results={}
        for target in targets:
            dest=folder/case/target
            info=project_build(src,dest,target,touch_layout=LAYOUT if case=='zones' else None,
                               seed=101 if case=='seeded' else None)
            check(info['toolchain']==pin and info['status']=='built' and not info['issues'],info)
            results[target]=dict(archive=info['archive'],bytes=(dest/'export.zip').stat().st_size,
                     generated=sha((dest/'report/generated.mjs').read_bytes()),
                     linked=sha((dest/'report/linked.json').read_bytes()),files=info['files'])
            print(case,target,info['archive'][:12],flush=True)
        check(digest(src)==before and len({(v['linked'],v['generated']) for v in results.values()})==1,case)
        outputs[case]=results
    check(pin==tree_hash()[0],'SDK changed')
    check(verify_source()==origin,'changed source fixture')
    ref=read(HOME/'records/p4/holdout/yard/build.json')
    check(outputs['yard']['browser']['archive']==ref['archive'],'different holdout')
    save(HOME/'records/p4/examples.json',dict(sdk=pin,examples=outputs))
    print('PASS',folder)

if __name__=='__main__':export(HOME/'artifacts/p4')
