"""An additive post-freeze fixture. No generated JS is kept as the reference."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'compat'))
from suite import HOME, DEFAULTS, schedule, read, save, validate, require, source_info, sha
from run import compare_case
import official, javascript

EVENTS=[[1,1],[2,1],[3,1],[1,2],[2,2],[3,2],[1,3],[2,3],[3,3],[1,4],[2,4],[3,4],[1,5],[2,5]]

def run(out):
    pin=read(HOME/'records/p3/sdk.json')['frozen']
    require(javascript.tree_hash()[0]==pin,'unfrozen SDK')
    file=HOME/'holdout/p3-case.json'
    spec={**DEFAULTS,'name':'default',**read(file)}
    spec=schedule(spec)
    validate(spec)
    before=source_info(spec)
    folder=out/spec['id']
    folder.mkdir(parents=True,exist_ok=False)
    official.capture(spec,folder/'official')
    javascript.run_group({spec['id']:spec},out,pin)
    result=compare_case(spec,folder)
    require(result['passed'],result['compatibility']['errors'][:5])
    events=read(folder/'official/events.json')
    require([row[4] for row in events]==EVENTS,events)
    require(before==source_info(spec) and javascript.tree_hash()[0]==pin,'inputs changed')
    save(out/'holdout.json',dict(sdk=pin,case_sha256=sha(file.read_bytes()),sources=before,**result))
    print('PASS',spec['id'],len(events),'events',len(result['compatibility']['metrics']),'pictures',pin)

def recheck(folder):
    import shutil, tempfile
    spec={**DEFAULTS,'name':'default',**read(HOME/'holdout/p3-case.json')}
    spec=schedule(spec)
    validate(spec)
    receipt=read(folder/'holdout.json')
    require(receipt['sdk']==javascript.tree_hash()[0]==read(folder/spec['id']/'build.json')['toolchain'],'holdout SDK mismatch')
    require(receipt['sources']==source_info(spec) and
            receipt['case_sha256']==sha((HOME/'holdout/p3-case.json').read_bytes()),'holdout source mismatch')
    with tempfile.TemporaryDirectory(prefix='holdout-read-') as scratch:
        target=Path(scratch)
        for name in ('js','official'):
            shutil.copytree(folder/spec['id']/name,target/name)
        result=compare_case(spec,target)
        require(result['passed'] and all(receipt[k]==v for k,v in result.items()),'holdout evidence mismatch')
        require([e[4] for e in read(target/'official/events.json')]==EVENTS,'wrong sequence')
    print('PASS holdout recheck')

if __name__=='__main__':
    if sys.argv[1:2]==['--recheck']:recheck(Path(sys.argv[2]).resolve())
    else:run(Path(sys.argv[1]).resolve())
