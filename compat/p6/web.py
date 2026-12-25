"""Browser delivery, offline fault injection and separately timed gesture runs."""
import math, subprocess, statistics
from pathlib import Path
from evidence import BASE,HOME,read,save,sha,need,golden,verify_images


def matrix(samples):
    for kind in ('split','single','heavy','heavy-single','prefetch'):
        yield kind,'browser',kind,False,False
    yield 'split','webgl2','webgl2',False,False
    for target in ('browser','douyin','wechat','taptap'):
        if target!='browser':yield 'split',target,target,False,False
        yield 'split',target,target+'-offline',True,False
    for i in range(samples):
        for kind in ('single','split','heavy-single','heavy','prefetch'):
            yield kind,'browser',f'timing/{kind}/{i}',False,True


def capture(artifacts,out,samples=3):
    out.mkdir(parents=True,exist_ok=False)
    tasks=[dict(dir=str(artifacts/group/target),dest=str(out/label),diagnostic=diag,offline=fault)
        for group,target,label,fault,diag in matrix(samples)]
    save(out/'jobs.json',tasks)
    subprocess.run(['node',BASE/'browser.cjs',out/'jobs.json'],cwd=HOME,timeout=60+len(tasks)*25,check=True)
    return review(artifacts,out,samples)


def readback(game,report,fault,diag):
    src=read(game/'report/packages.json')
    target=src['target']
    sdk=target!='browser'
    obs=report['observed']
    names=list(golden()['images'])
    need(report['target']==target and report['offline']==fault and report['diagnostic']==diag,'browser job mismatch')
    need(report['mode']==('SDK contract in Chromium' if sdk else 'browser'),'wrong platform level')
    need(obs['clips']==1 and not obs['errors'] and obs['wake']==int(sdk),'SDK callbacks or playback')
    need(report['chrome'] and [i['name'] for i in report['events']]==names,'missing events')
    split='reef' in src['packages']
    prefetch=any(g.get('prefetch')=='first_present' for g in src['rules']['packages'])
    need(report['prefetch']==prefetch,'prefetch mismatch')
    need(obs['mounts']==(['reef']*(1+int(fault)) if sdk and split else []),'SDK mount count')
    need(bool(report['failures'])==fault,'unexpected fault result')
    reads=report['requests']
    before=set()
    main={f['path'] for f in src['files'].values() if f['package']=='main' and 'notice' not in f['roles']}
    late=set(src['packages']['reef']['files']) if split else set()
    valid=main|late|{'game.js'}
    if not sdk:valid.add('index.html')
    expected={k:(game/'payload'/k).stat().st_size for k in valid}
    need({r['key'] for r in reads}==valid,'unobserved payload path')
    for r in reads:
        key=r['key']
        need(r['bytes']==expected[key] and r['state'] in {'boot',*names},('request drift',r))
        if r['state']=='boot':before.add(key)
        if key in late and not prefetch:need(r['state']=='reef-arrival',('early read',r))
    need(main<=before,'partial main load')
    late_io=[q for q in obs['reads'] if q[0] in late]
    if split:
        need(late_io and min(q[1] for q in late_io)>=1,'late request before first render')
        start=min(q[2] for q in late_io)
        need(prefetch==(start<report['events'][3]['end']),'late request timing')
    phases={}
    if diag:
        # Actual JS-consumed payload bytes. The two document resources have
        # already completed by the first marker. Never equate a speculative
        # fetch *start* with a completed response or a decoded texture.
        entries={'game.js','index.html'}
        marks=obs['marks']
        finish=obs['completed']
        need({k for k,_,_ in finish}==valid-entries,'missing consumed assets')
        need(len(finish)==len(reads)-len(entries),'unmatched asset consumption')
        need(all(n==expected[k] and 0<=t<=report['events'][-1]['end'] for k,n,t in finish),'completed bytes')
        for label,marker in [('present','firstPresentation'),('input','input'),('feedback','feedback')]:
            total=sum(expected[k] for k in entries)
            consumed=[(k,n) for k,n,t in finish if t<=marks[marker]]
            need(main<={k for k,n in consumed},'first draw before main load')
            phases['bytes_at_'+label]=total+sum(n for _,n in consumed)
            phases['late_bytes_at_'+label]=sum(n for k,n in consumed if k in late)
            if label=='present' or not prefetch:
                need(phases['late_bytes_at_'+label]==0,'premature subpackage consumption')
    return dict(first_phase_unique_bytes=sum(expected[k] for k in before),
                first_phase_read_bytes=sum(r['bytes'] for r in reads if r['state']=='boot'),
                all_read_bytes=sum(r['bytes'] for r in reads),
                unique_bytes=sum(expected.values()),faults=len(report['failures']),**phases)


def elapsed(report):
    events,obs,mem=report['events'],report['observed'],report['memory']
    marks=obs['marks']
    present,down,up,feedback,frame=(marks[k] for k in ('firstPresentation','input','released','feedback','firstFrameAfterRelease'))
    need(0<marks['canvasReady']<=present<=down<=up<=feedback<=frame<=events[1]['end'],'time order')
    need([m['event'] for m in mem]==[i['name'] for i in events] and
         all(r['js_heap_used']>0 for r in mem),'heap observation')
    frames=obs['frames']
    need(all(a<=b<=c for (a,b),(c,_) in zip(frames,frames[1:])),'frame interval')
    slices={}
    for key,lo,hi in [('port',0,events[3]['end']),('crossing',events[3]['end'],events[4]['end']),
                      ('reef',events[4]['end'],events[7]['end']),('return',events[7]['end'],events[8]['end'])]:
        times=[b-a for a,b in frames if lo<=a<hi]
        gaps=[c-a for (a,_),(c,_) in zip(frames,frames[1:]) if lo<c<=hi]
        need(times and gaps,('missing render',key))
        slices[key]=dict(frames=len(times),max_js_ms=max(times),max_gap_ms=max(gaps),
                         gaps_over_50_ms=sum(g>50 for g in gaps))
    return dict(canvas_ready_ms=marks['canvasReady'],first_present_ms=present,gesture_down_ms=down,gesture_up_ms=up,
                first_correct_draw_ms=feedback,release_to_correct_draw_ms=feedback-up,
                js_heap_port=mem[0]['js_heap_used'],js_heap_max_sample=max(r['js_heap_used'] for r in mem),
                js_heap_return=mem[-1]['js_heap_used'],phases=slices)


def review(artifacts,out,samples=3):
    ref=golden()
    result={'checks':{},'performance':{},'samples':samples}
    for group,target,label,offline,diag in matrix(samples):
        d=out/label
        report=read(d/'replay.json')
        io=readback(artifacts/group/target,report,offline,diag)
        if diag:
            need(not list(d.glob('*.png')),'timed run used screenshots')
            result['performance'].setdefault(group,[]).append({**io,**elapsed(report),'browser':report['chrome']})
        else:
            pictures=verify_images(d,ref,offline)
            result['checks'][label]=dict(io=io,images=pictures,mode=report['mode'])
    result['median']={name:{key:statistics.median(r[key] for r in rows) for key in rows[0]
                        if key not in ('phases','browser')} for name,rows in result['performance'].items()}
    return result


if __name__=='__main__':
    import sys
    inputs=Path(sys.argv[1]).resolve()
    out=Path(sys.argv[2]).resolve()
    samples=int(sys.argv[3])
    if '--recheck' not in sys.argv:
        save(out/'web.json',capture(inputs,out,samples))
    data=review(inputs,out,samples)
    need(data==read(out/'web.json'),'browser replay changed')
    for key,row in data['median'].items():
        print(key,{k:round(v,2) for k,v in row.items() if 'ms' in k or 'unique' in k})
