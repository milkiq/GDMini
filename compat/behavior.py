"""Pair semantic milestones across independent clocks. Frame numbers are local evidence."""
import math
import numpy as np
from suite import read, require
from images import filename, load_image, cross, digest, viewport, centers
from checks import equal


def anchors(spec, folder):
    """A trace may contain any number of presentations and physics steps.
    Signal delivery and property changes select frames without looking at the golden.
    """
    frames=read(folder/'frames.json')
    events=read(folder/'events.json')
    stamps=read(folder/'timeline.json')
    times=stamps['present_ms']
    require(len(frames)==len(times)>0,'missing presentation timestamps')
    require(all(type(t) in (int,float) and math.isfinite(t) and t>0 for t in times)
            and all(a<b for a,b in zip(times,times[1:])),'nonmonotonic presentation times')
    last=0
    for index,(frame,tick,fields) in enumerate(frames,1):
        require(type(frame) is int and frame==index and type(tick) is int and tick>=last
                and fields.keys()>=spec['watch'].keys(),'incomplete local trace')
        require(all(v is None or isinstance(v,(str,bool)) or type(v) in (int,float) and math.isfinite(v)
                    for v in fields.values()),'invalid session sample')
        last=tick
    seq=spec['behavior']['sequence']
    accepted={x['signal'] for x in seq if 'signal' in x}
    changes={x['change'] for x in seq if 'change' in x}
    ordered=[]
    prior_ms=0
    for count,cmd in enumerate(stamps['inputs']):
        n=cmd['frame']
        require(type(n) is int and type(cmd['down']) is bool and type(cmd['at_ms']) in (float,int)
                and 1<=n<=len(times) and max(prior_ms,times[n-2] if n>1 else 0)<=cmd['at_ms']<=times[n-1],
                'invalid input or outside presentation interval')
        prior_ms=cmd['at_ms']
        args=[cmd['code']] if 'code' in cmd else []
        ordered.append((n,0,count,'input','down' if cmd['down'] else 'up',args,cmd['at_ms']))
    prior=(0,0)
    for count,(frame,tick,phase,label,args) in enumerate(events):
        require(type(frame) is int and type(tick) is int and prior<=(frame,tick)
                and 1<=frame<=len(times) and (frames[frame-2][1] if frame>1 else 0)<=tick<=frames[frame-1][1]
                and isinstance(args,list) and phase in ('input','mount','physics','process'),
                'signal outside local session or out of order')
        prior=(frame,tick)
        if label in accepted:
            ordered.append((frame,1,count,'signal',label,args,times[frame-1]))
    for name in sorted(changes):
        for pos in range(1,len(frames)):
            v=frames[pos][2][name]
            if v!=frames[pos-1][2][name]:
                ordered.append((pos+1,2,0,'change',name,[v],times[pos]))
    ordered.sort(key=lambda point:point[:3])
    names=[(point[3],point[4]) for point in ordered]
    wanted=[next((kind,x[kind]) for kind in ('input','signal','change') if kind in x) for x in seq]
    require(names==wanted, ('event order or count',wanted,names))
    result={}
    for contract,point in zip(seq,ordered):
        n,_,_,kind,label,args,ms=point
        sample=n-int(contract.get('before',False))
        require(sample>=1,'missing pre-action sample')
        values=frames[sample-1][2]
        result[contract['id']]=dict(frame=sample,at_ms=ms,args=args,
            values={key:values[key] for key in contract.get('fields',{})})
    return result


def visual_track(spec, track, points, folder, *, official):
    """Compare observed coordinates with images on this side only, including intermediate poses.
    The fixture supplies a region with one green marker on a flat background.
    """
    scale,left,top,w,h=(1,0,0,*spec['size']) if official else viewport(spec)
    x,y,r,b=track['region']
    tolerance=track['tolerance_px']
    rows=read(folder/'frames.json')
    start=points[track['from']]['frame']
    end=points[track['until']]['frame']
    require(start<end,'missing motion interval')
    found=None
    errors=[]
    samples=[]
    maximum=0
    for i in range(start,end+1):
        pixel=load_image(folder/filename(i),[w,h],True)
        crop=pixel[top+y*scale:top+b*scale,left+x*scale:left+r*scale]
        if 'rgb' in track:
            mask=(np.abs(crop[:,:,:3]-track['rgb'])<=track['color_tolerance']).all(axis=2)&(crop[:,:,3]==255)
            ys,xs=mask.nonzero()
            center=[xs.mean(),ys.mean()] if len(xs) else None
        else:center=centers(crop)
        values=rows[i-1][2]
        position=[values[key] for key in track['axis_fields']]
        require(all(type(v) in (float,int) for v in position),'missing tracked position')
        expected=[(a-origin)*scale for a,origin in zip(position,[x,y])]
        visible=None if center is None else [float(v)+0.5 for v in center]
        error=None if visible is None else max(abs(a-b) for a,b in zip(expected,visible))
        if error is not None:maximum=max(maximum,error)
        if error is None or error>tolerance:
            errors.append(dict(kind='visual-state',anchor=track['id'],frame=i,
                               expected=expected,actual=visible,offset_px=error))
        if i==start:
            origin=visible
        elif found is None and visible is not None and origin is not None:
            if max(abs(a-b) for a,b in zip(visible,origin))>tolerance:
                found=i
        samples.append(dict(frame=i,logic_px=expected,visible_px=visible))
    first=points[track['starts']]['frame']
    if found!=first:
        errors.append(dict(kind='visual-onset',anchor=track['id'],frame=first,
                           expected=first,actual=found))
    return dict(samples=len(samples),first_visible=found,max_px=round(maximum,6),path=samples),errors


def compare_behavior(spec, ref, actual, diff, *, regression=False, fault=False):
    base,seen=anchors(spec,ref),anchors(spec,actual)
    errors=[]
    timings={}
    metrics={}
    mapping={}
    for contract in spec['behavior']['sequence']:
        name=contract['id']
        a,b=base[name],seen[name]
        mapping[name]=dict(reference=a['frame'],actual=b['frame'])
        def error(kind,expected,actual):
            errors.append(dict(kind=kind,anchor=name,expected=expected,actual=actual))
        if 'args' in contract:
            require(equal(a['args'],contract['args']), (name,'invalid reference target'))
        if not equal(a['args'],b['args']):
            error('target',a['args'],b['args'])
        for key,want in contract.get('fields',{}).items():
            tol=spec['epsilon'].get(key,0)
            require(equal(a['values'][key],want,tol), (name,'reference assertion',key))
            if not equal(a['values'][key],b['values'][key],tol):
                error('state.'+key,a['values'][key],b['values'][key])
        if 'after' in contract:
            start=contract['after']
            ref_time=a['at_ms']-base[start]['at_ms']
            measured=b['at_ms']-seen[start]['at_ms']
            require(0<=ref_time<=contract['budget_ms'], (name,'reference exceeds budget'))
            timings[name]=dict(from_event=start,reference_ms=round(ref_time,4),
                               actual_ms=round(measured,4),limit_ms=contract['budget_ms'])
            if measured<0 or measured>contract['budget_ms'] or abs(measured-ref_time)>contract['drift_ms']:
                error('latency',timings[name],round(measured,4))
        if 'fields' in contract and contract.get('image',True):
            # Neighbors are opt-in evidence under a common presentation clock.
            # The two runs independently select the local event before applying offsets.
            offsets=(-1,0,1) if spec['behavior'].get('snapshots')=='events' else (0,)
            for offset in offsets:
                suffix={-1:'.before',0:'',1:'.after'}[offset]
                item=name+suffix
                mapping[item]=dict(reference=a['frame']+offset,actual=b['frame']+offset)
                expected=filename(a['frame']+offset)
                candidate=filename(b['frame']+offset)
                size=viewport(spec)[-2:]
                left=load_image(ref/expected,size if regression or spec['compare'].get('reference')=='native' else spec['size'])
                right=load_image(actual/candidate,size,True)
                if regression:
                    metric=dict(reference=digest(left),actual=digest(right),
                                reasons=[] if digest(left)==digest(right) else ['same-backend-rgba'])
                else:
                    metric=cross(spec,left,right,diff/(item+'.png'))
                if metric['reasons']:
                    error('image'+suffix,expected,metric['reasons'])
                metrics[item]=metric
    for inv in spec['behavior'].get('invariants',[]):
        def fulfills(records,points):
            start=points[inv['from']]['frame']-1
            end=points[inv['until']]['frame']-1
            # 'held until release' excludes release. A path's last segment includes its endpoint.
            stop=end if 'equals' in inv else end+1
            values=[r[2][inv['field']] for r in records[start:stop]]
            if not values:return False
            if 'equals' in inv:return all(equal(inv['equals'],v) for v in values)
            return all((a<=b if inv['monotonic']=='up' else a>=b) for a,b in zip(values,values[1:]))
        require(fulfills(read(ref/'frames.json'),base), ('invalid reference slice',inv))
        if not fulfills(read(actual/'frames.json'),seen):
            errors.append(dict(kind='invariant',anchor=inv['from'],expected=inv,actual='constraint violated'))
    tracks={}
    for track in spec['behavior'].get('tracks',[]):
        before,invalid=visual_track(spec,track,base,ref,official=not regression)
        require(not invalid,('reference visual track',invalid[:2]))
        now,violations=visual_track(spec,track,seen,actual,official=False)
        tracks[track['id']]=dict(reference=before,actual=now)
        errors.extend(violations)
    passed=not errors
    if fault:
        f=spec['fault']
        if f['kind']=='mispoint':
            # A near-center displacement can preserve every image and the hit
            # count. It must still trip the input/geometry contract.
            passed=any(e['anchor']==f['at'] and e['kind']=='state.'+f['field'] for e in errors) and all(
                e['anchor']==f['at'] and e['kind'].startswith('state.') for e in errors)
        elif f['kind'] in ('sampler','clip'):
            reason='texture' if f['kind']=='sampler' else 'pixel'
            passed=bool(errors) and [e['anchor'] for e in errors]==f['anchors'] and all(
                e['kind']=='image' and e['actual']==[reason] for e in errors)
        elif f['kind']=='contact':
            kinds={e['kind'] for e in errors if e['anchor']==f['at']}
            timing=timings[f['at']]
            lag=timing['actual_ms']-timing['reference_ms']
            passed=(kinds=={'state.'+f['field'],'image'} and
                    abs(lag-1000/spec['physics_hz'])<.001 and all(e['anchor']==f['at'] for e in errors))
        elif f['kind']=='desync':
            passed=(len(errors)==1 and errors[0]['kind']=='visual-state' and
                    errors[0]['anchor']==f['track'] and errors[0]['frame']==f['frame'] and
                    errors[0]['offset_px']==abs(f['x']))
        else:
            passed=bool(errors) and all(e['kind']=='latency' for e in errors) and any(
                e['anchor']==f['at'] for e in errors)
    return dict(passed=passed,first=errors[0]['anchor'] if errors else None,errors=errors,
                timings=timings,anchors=mapping,metrics=metrics,tracks=tracks,frames=len(read(actual/'frames.json')),
                events=len(read(actual/'events.json')),samples=sum(len(v['values']) for v in seen.values()))
