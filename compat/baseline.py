"""Versioned baseline storage. Verification never has an update flag."""
import os, shutil, uuid
from suite import HERE, PIN, read, save, sha, fingerprint, source_info, require, schedule, capture_ids

GOLDEN=HERE/'golden'
LOCK=HERE/'baseline.lock.json'


def contract(cases,rules):
    return dict(version=1,godot=PIN['commit'],rules=rules,
        cases={k:dict(plan=s,sources=source_info(s)) for k,s in cases.items()},
        policies={n:sha((HERE/n).read_bytes()) for n in
                  ('observe.gd','probe.mjs','images.py','behavior.py','checks.py','browser.cjs','suite.py',
                   'obligations.py','javascript.py','official.py','run.py')})


def index(folder,cases):
    files={}
    for key in cases:
        for mode in ('official','js'):
            root=folder/key/mode
            require(root.is_dir() and not root.is_symlink(), 'missing recording '+str(root))
            spec=schedule(cases[key],reference=True) if mode=='official' else cases[key]
            expected={'environment.json','frames.json','physics.json','events.json'}
            expected.update('frame-%04d.png'%i for i in capture_ids(spec,read(root/'events.json')))
            if 'behavior' in spec:expected.add('timeline.json')
            found={f.name for f in root.iterdir()}
            require(found==expected,('missing or unexpected baseline files',root,sorted(found^expected)[:8]))
            for f in sorted(root.iterdir()):
                require(f.is_file() and not f.is_symlink() and f.suffix in ('.json','.png'), f)
                files[f.relative_to(folder).as_posix()]=sha(f.read_bytes())
    return files


def manifest(folder,cases,rules):
    return dict(contract=contract(cases,rules),files=index(folder,cases))


def check_manifest(record,folder,cases,rules):
    expected=record['contract']
    now=contract(cases,rules)
    for k in now:
        if expected.get(k)!=now[k]:
            before,after=expected.get(k),now[k]
            issues=[]
            if isinstance(before,dict) and isinstance(after,dict):
                issues=[key for key in sorted(set(before)|set(after)) if before.get(key)!=after.get(key)]
            raise ValueError(('contract changed',k,issues,'review a new candidate'))
    have=index(folder,cases)
    want=record['files']
    require(have==want,('missing or modified baseline files',
                        [k for k in sorted(have.keys()|want.keys()) if have.get(k)!=want.get(k)][:8]))


def current(cases,rules):
    lock=read(LOCK)
    require(lock.get('godot')==PIN['editor_version'],'wrong baseline editor')
    pin=lock['digest']
    require(len(pin)==64 and all(c in '0123456789abcdef' for c in pin),'invalid baseline ID')
    folder=GOLDEN/pin
    require((folder/'index.json').is_file(),
            f'Missing legacy baseline. Restore compat/golden/{pin}/ from the reviewed archive, '
            'then run python -B -X utf8 compat/run.py audit. See compat/README.md.')
    record=read(folder/'index.json')
    require(fingerprint(record)==pin,'invalid baseline digest')
    check_manifest(record,folder,cases,rules)
    return folder


def promote(run,cases,rules,digest):
    require(not os.environ.get('CI'),'baseline promotion is an explicit local review action')
    record=read(run/'candidate.json')
    require(fingerprint(record)==digest,'confirmation digest mismatch')
    status=read(run/'summary.json')
    require(status['passed'] and status['command']=='record' and status['candidate']==digest
            and status.get('failures')=={} and set(status['cases'])==set(cases)
            and all(v.get('passed') is True for v in status['cases'].values()),
            'candidate did not pass a full run')
    check_manifest(record,run/'data',cases,rules)
    GOLDEN.mkdir(exist_ok=True)
    dest=GOLDEN/digest
    if not dest.exists():
        # A directory created with mode 0700 keeps its owner-only ACL when
        # renamed on Windows. A shared checkout must inherit the parent's rules.
        staged=GOLDEN/('.capture-'+uuid.uuid4().hex)
        staged.mkdir()
        try:
            for k in cases:
                for source in ('official','js'):
                    shutil.copytree(run/'data'/k/source,staged/k/source)
            save(staged/'index.json',record)
            check_manifest(record,staged,cases,rules)
            staged.rename(dest)
        finally:
            if staged.exists():
                shutil.rmtree(staged)
    require(read(dest/'index.json')==record,'existing baseline ID has different data')
    check_manifest(record,dest,cases,rules)
    # Preserve all older versions for explicit rollback and review.
    path=LOCK.with_name('.next-'+uuid.uuid4().hex+'.json')
    try:
        save(path,dict(digest=digest,godot=PIN['editor_version']))
        os.replace(path,LOCK)
    finally:
        path.unlink(missing_ok=True)
    return dest
