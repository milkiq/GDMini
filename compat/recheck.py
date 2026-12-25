"""Audit a saved successful verify run without Godot, Node.js or a graphics context.
Recompute results in scratch space. This does not execute the current engine.
"""
from pathlib import Path
import argparse
import shutil
import tempfile
from baseline import current
from obligations import obligations,coverage
from run import compare_case
from suite import discover, read, require


def replay(folder):
    cases=discover()
    rules=obligations(cases)
    locked=current(cases,rules)
    report=read(folder/'summary.json')
    require(report['command']=='verify' and report['passed'] and not report['failures'],
            'an intact verify report is required')
    require(report['baseline']==locked.name,'different baseline')
    require(set(report['cases'])==set(cases),'incomplete or unknown configuration')
    results={}
    with tempfile.TemporaryDirectory(prefix='gdmini-evidence-') as tmp:
        scratch=Path(tmp)
        for key,s in cases.items():
            data=folder/'data'/key
            work=scratch/key
            work.mkdir()
            build=read(data/'build.json')
            require(build['toolchain']==report['sdk'],('different SDK',key))
            for name in ('official','js')+(('fault',) if 'fault' in s else ()):
                files=data/name
                require(files.is_dir() and not files.is_symlink(),('missing evidence',files))
                dest=work/name
                dest.mkdir()
                for item in files.iterdir():
                    require(item.is_file() and not item.is_symlink() and item.suffix in ('.json','.png'),item)
                    shutil.copyfile(item,dest/item.name)
            now=compare_case(s,work,locked/key)
            require(now['passed'] and now==report['cases'][key],('verdict or metrics changed',key,now.get('error')))
            for channel in ('diff-js','diff-fault','same-backend'):
                expected=work/channel
                recorded=data/channel
                require({p.name:p.read_bytes() for p in expected.glob('*.png')}==
                        {p.name:p.read_bytes() for p in recorded.glob('*.png')},('different visual report',key,channel))
            results[key]=now
    proof=coverage(cases,rules,results,folder/'data')
    require(proof==read(folder/'coverage.json') and proof['satisfied']==proof['required']
            and not proof['unverified'] and report['coverage']==
            {k:proof[k] for k in ('required','satisfied','declared','associated')},'coverage inconsistent')
    return dict(configurations=len(cases),checkpoints=sum(len(r['compatibility']['metrics']) for r in results.values()),
                controls=sum('injection' in r for r in results.values()),baseline=locked.name)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path)
    print('PASS',replay(parser.parse_args().folder.resolve()))
