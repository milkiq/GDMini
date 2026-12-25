"""Check the P4 candidate against the complete retained P3 evidence, before adoption."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'compat'))
import baseline
from suite import HOME, read, require, fingerprint, discover, sha, save
from obligations import obligations

def audit(run):
    suites=discover()
    candidate=read(run/'candidate.json')
    summary=read(run/'summary.json')
    require(summary['command']=='record' and summary['passed'] and not summary['failures'],'failed recording')
    require(fingerprint(candidate)==summary['candidate'],'recording digest mismatch')
    require(read(HOME/'records/p4/sdk.json')['frozen']==summary['sdk'],'wrong SDK')
    baseline.check_manifest(candidate,run/'data',suites,obligations(suites))
    previous=read(HOME/'records/p3/baseline.lock.json')['digest']
    prior=baseline.GOLDEN/previous
    saved=read(prior/'index.json')
    require(fingerprint(saved)==previous,'prior index changed')
    old=saved['contract']['cases']
    require(saved['contract']['godot']==candidate['contract']['godot'],'changed engine reference')
    require(all(candidate['contract']['cases'].get(k)==s for k,s in old.items()),'old plans or project contents drifted')
    require(all(candidate['contract']['rules'].get(k)==v for k,v in saved['contract']['rules'].items()),
            'prior obligations no longer match')
    different=[]
    for key,expected in saved['files'].items():
        if expected!=candidate['files'].get(key) or sha((prior/key).read_bytes())!=expected:different.append(key)
    require(not different,('changed prior evidence',different[:6]))
    return dict(previous=previous,candidate=summary['candidate'],sdk=summary['sdk'],
                previous_cases=len(old),previous_obligations=len(saved['contract']['rules']),
                identical_files=len(saved['files']),different=different,
                added_cases=sorted(set(suites)-set(old)),coverage=summary['coverage'])

if __name__=='__main__':
    result=audit(Path(sys.argv[1]).resolve())
    if len(sys.argv)>2:save(Path(sys.argv[2]),result)
    print('PASS',result)
