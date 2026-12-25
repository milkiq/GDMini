"""Replay the external project on two additional controlled presentation clocks.

Pair milestones by signal/input and occurrence. Rate-dependent values always come
from a new stock run at that rate. Never project a 60 Hz coordinate onto 30 Hz.
"""
import copy,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'compat'))
import official,javascript
from suite import discover,read,require,schedule,validate,sha,save
from behavior import anchors
from images import filename,load_image,digest
from checks import load_trace,equal


def plans():
    cases=discover()
    result={}
    for source in ('pong','miss'):
        for hz in (30,120):
            spec=copy.deepcopy(cases[source])
            spec['behavior']['reference_hz']=spec['render_hz']=hz
            spec=schedule(spec)
            validate(spec)
            result[source+str(hz)]=spec
    return result


def collect(folder,sdk):
    tests=plans()
    for name,spec in tests.items():
        official.capture(spec,folder/name/'official')
    javascript.run_group(tests,folder,sdk)
    return verify(folder,sdk)


def verify(folder,sdk):
    results={}
    for name,spec in plans().items():
        sample=folder/name
        build=read(sample/'build.json')
        require(build['toolchain']==sdk,'wrong comparison SDK')
        ref,actual=sample/'official',sample/'js'
        a=load_trace(spec,ref,official=True)
        b=load_trace(spec,actual)
        require(read(actual/'environment.json')['observerVerified'] is True,'observer parity missing')
        first,second=anchors(spec,ref),anchors(spec,actual)
        fields=list(spec['watch'])
        states=[]
        pairs=[]
        compared=set()
        for contract in spec['behavior']['sequence']:
            key=contract['id']
            start,seen=first[key],second[key]
            require(start['args']==seen['args']==contract.get('args',start['args']),('event target',name,key))
            # Controlled rates only. A display tick of latency cannot slip through.
            require(abs(start['at_ms']-seen['at_ms'])<0.001,('different event timing',name,key))
            ix,jx=start['frame'],seen['frame']
            left,right=a['frames'][ix-1],b['frames'][jx-1]
            require(left[1]==right[1],('different local physics progress',name,key))
            for field in fields:
                require(equal(left[2][field],right[2][field],spec['epsilon'].get(field,0)),
                        ('state',name,key,field,left[2][field],right[2][field]))
            states.append(dict(event=key,at_ms=round(start['at_ms'],4),reference=ix,js=jx,
                               ticks=left[1],x=left[2]['x'],direction=[left[2]['dx'],left[2]['dy']]))
            if 'fields' not in contract or not contract.get('image',True):continue
            for delta in (-1,0,1):
                keyframe=ix+delta,jx+delta
                if keyframe not in compared:
                    expected=load_image(ref/filename(ix+delta),spec['size'])
                    got=load_image(actual/filename(jx+delta),spec['size'])
                    require(digest(expected)==digest(got),('RGBA mismatch',name,key,delta))
                    compared.add(keyframe)
                pairs.append(keyframe)
        require(a['events'] and len(a['events'])==len(b['events'])==sum(
            'signal' in e for e in spec['behavior']['sequence']),('signal count',name))
        require(len(pairs)==(42 if name.startswith('pong') else 12),('image count',name))
        # Diagnostics only. Cross-rate and recorded-device acceptance is event based.
        errors={k:max(abs(x[2][k]-y[2][k]) for x,y in zip(a['frames'],b['frames'])) for k in fields}
        results[name]=dict(hz=spec['render_hz'],archive=build['archive'],events=len(a['events']),
            anchors=states,images=len(pairs),distinct_pairs=len(compared),presentations=len(b['frames']),
            controlled_max_abs_error=errors)
    return dict(passed=True,configurations=results,evidence={
        f.relative_to(folder).as_posix():sha(f.read_bytes()) for f in sorted(folder.rglob('*')) if f.is_file()})


if __name__=='__main__':
    folder=Path(sys.argv[2]).resolve()
    check=verify if sys.argv[1]=='--recheck' else collect
    require(sys.argv[1] in ('--recheck','--collect'),'choose --collect or --recheck')
    report=check(folder,javascript.tree_hash()[0])
    if len(sys.argv)>3:save(Path(sys.argv[3]),report)
    for case,stats in report['configurations'].items():
        print('PASS',case,stats['events'],'area signals',stats['images'],'checks',stats['distinct_pairs'],'distinct images')
