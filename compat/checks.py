"""All comparisons are by declared frame/step, never by nearest or final frame."""
import math
import numpy as np
from suite import read, require, PIN, capture_ids
from images import cross, filename, load_image, viewport, same_backend

TRACE=('events','physics','frames')


def equal(a,b,atol=0):
    if type(a) in (int,float) and type(b) in (int,float):
        return math.isfinite(a) and math.isfinite(b) and abs(a-b)<=atol
    if type(a)!=type(b):
        return False
    if isinstance(a,list):
        return len(a)==len(b) and all(equal(x,y) for x,y in zip(a,b))
    if isinstance(a,dict):
        return a.keys()==b.keys() and all(equal(a[k],b[k]) for k in a)
    return a==b


def verify_picks(s,folder,env):
    """Reconstruct the click from the saved backbuffer, independent of the JS driver."""
    commands=[c for c in s['inputs'] if 'aim' in c]
    picks=env.get('picks',[])
    require(isinstance(picks,list) and len(commands)==len(picks),'missing or extra target picks')
    if not commands:return
    scale,left,top,width,height=viewport(s)
    sx,sy=(width/s['size'][0],height/s['size'][1]) if s.get('aspect')=='ignore' else (scale,scale)
    ratios=(width/s['screen'][0],height/s['screen'][1])
    target=s['target']
    for cmd,pick in zip(commands,picks):
        f=cmd['frame']
        require(all(equal(cmd[k],pick.get(k)) for k in ('frame','aim','down')),('pick order',f))
        data=load_image(folder/filename(f-1),(width,height))
        mask=(np.abs(data[:,:,:3]-target['rgb'])<=target['tolerance']).all(axis=2)&(data[:,:,3]==255)
        ys,xs=mask.nonzero()
        require(len(xs)>0,('missing visible target',f))
        l,r,t,b=int(xs.min()),int(xs.max())+1,int(ys.min()),int(ys.max())+1
        require(equal(pick['box'],[l,t,r,b]) and len(xs)==(r-l)*(b-t),('target shape',f))
        require(abs((r-l)-target['size'][0]*sx)<.5 and abs((b-t)-target['size'][1]*sy)<.5,
                ('target size',f))
        require(len(pick['screen'])==2 and all(equal(u,v,.25/k) for u,v,k in zip(
            cmd['screen'],pick['screen'],ratios)),('unexpected external point',f))
        x,y=[v*k for k,v in zip(pick['screen'],ratios)]
        aim=cmd['aim']
        if aim=='bar':
            require(not (left<=x<width-left and top<=y<height-top),('inside content',f))
        else:
            u={'left':0,'inner_right':31,'right':32,'outer':33}.get(aim,16)
            require(abs(x-(l+(r-l)*u/32))<=.25 and abs(y-(b if aim=='bottom' else (t+b)/2))<=.25,
                    ('missed visible target',f,aim))


def load_trace(s,folder,official=False,check_expected=False):
    data={name:read(folder/(name+'.json')) for name in TRACE}
    env=read(folder/'environment.json')
    if official:
        require(env['renderer']=='gl_compatibility' and env['version']==PIN['commit']
                and env['driver']!='dummy' and env['physics_hz']==s['physics_hz'],'wrong reference environment')
    else:
        require(env['driver']=='canvas2d' and env['dpr']==s['dpr'] and env['screen']==s['screen'],
                'wrong browser environment')
    frames=data['frames']
    require(len(frames)==s['frames'],'missing or extra frame')
    last=0
    for i,(frame,tick,values) in enumerate(frames,1):
        require(frame==i and type(tick) is int and tick>=last,'frame order')
        last=tick
    require(len(data['physics'])==last,'incomplete physics capture')
    for i,(f,t,values) in enumerate(data['physics'],1):
        low=0 if f==1 else frames[f-2][1]
        require(t==i and 1<=f<=len(frames) and low<t<=frames[f-1][1], 'step order')
    hooks={p+':'+n:arity for p,n,arity in s['signals']}
    for f,t,phase,name,args in data['events']:
        require(phase in ('mount','physics','input','process') and name in hooks and
                len(args)==hooks[name] and 1<=f<=len(frames) and 0<=t<=frames[f-1][1], 'bad event')
    for _,_,row in frames+data['physics']:
        require(row.keys()==s['watch'].keys(), 'unexpected or missing observation')
        require(all(v is None or isinstance(v,(str,bool)) or type(v) in (int,float) and math.isfinite(v)
                    for v in row.values()),'invalid sample')
    if check_expected:
        for n,k,value in s['expect']:
            actual=frames[n-1][2][k]
            require(equal(value,actual,s['epsilon'].get(k,0)),('independent assertion',n,k,value,actual))
        require(not hooks or data['events'], 'empty signal trace')
    wanted={filename(n) for n in capture_ids(s,data['events'])}
    require(wanted=={p.name for p in folder.glob('frame-*.png')}, 'missing or extra image')
    if not official:verify_picks(s,folder,env)
    return data


def differences(s, expected, actual):
    failures=[]
    for name in TRACE:
        left,right=expected[name],actual[name]
        if name=='events':
            for i in range(max(len(left),len(right))):
                x=left[i] if i<len(left) else None
                y=right[i] if i<len(right) else None
                if not equal(x,y):
                    failures.append(dict(kind=name,frame=min(r[0] for r in (x,y) if r),index=i,
                                         expected=x,actual=y))
            continue
        # Multiple physics ticks may share a frame. Never zip unlike time points.
        a={(f,t):v for f,t,v in left}
        b={(f,t):v for f,t,v in right}
        for f,t in sorted(a.keys()|b.keys()):
            x,y=a.get((f,t)),b.get((f,t))
            if x is None or y is None:
                failures.append(dict(kind=name,frame=f,tick=t,expected=x,actual=y))
                continue
            for k in sorted(s['watch']):
                if not equal(x[k],y[k],s['epsilon'].get(k,0)):
                    failures.append(dict(kind=name,frame=f,tick=t,field=k,expected=x[k],actual=y[k]))
    return sorted(failures,key=lambda x:x['frame'])


def measure(s,ref,actual,diff_dir,*,fault=False):
    left=load_trace(s,ref,official=True,check_expected=True)
    right=load_trace(s,actual)
    errors=differences(s,left,right)
    metrics={}
    for n in s['capture']:
        file=filename(n)
        a=load_image(ref/file,viewport(s)[-2:] if s['compare'].get('reference')=='native' else s['size'])
        b=load_image(actual/file,viewport(s)[-2:],True)
        metrics[str(n)]=cross(s,a,b,diff_dir/file)
    state=sorted({e['frame'] for e in errors if e['kind']!='events'})
    event=any(e['kind']=='events' for e in errors)
    visual=[int(k) for k,v in metrics.items() if v['reasons']]
    first=min([e['frame'] for e in errors]+visual,default=None)
    mismatches=dict(state=state,events=event,images=visual)
    wanted=s['fault'] if fault else dict(state=[],events=False,images=[])
    passed=all(wanted[k]==v for k,v in mismatches.items())
    if passed and not fault:
        load_trace(s,actual,check_expected=True)
        require(read(actual/'environment.json')['observerVerified'] is True,'observer parity missing')
    return dict(passed=passed,first=first,mismatches=mismatches,errors=errors,metrics=metrics,
                events=len(right['events']),ticks=len(right['physics']),frames=len(right['frames']),
                samples=len(s['watch'])*(len(right['frames'])+len(right['physics'])))


def regression(s,baseline,current,out):
    left=load_trace(s,baseline,check_expected=True)
    right=load_trace(s,current)
    require(read(baseline/'environment.json')==read(current/'environment.json'),
            'JS environment changed. Recheck in the pinned environment or review a new profile.')
    drift=[name for name in TRACE if not equal(left[name],right[name])]
    frames=same_backend(s,baseline,current,out)
    return dict(passed=not (drift or frames),trace=drift,images=frames)
