"""Case discovery and read-only source tracking. Only trusted local Godot fixtures."""
import json, math, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
HOME = HERE.parent
sys.path.insert(0, str(HOME / 'build'))
from source import CACHE, PIN, STOCK, files, read, save, sha, stage, invoke, toolcheck


def require(ok, why):
    if not ok:
        raise ValueError(str(why))


def fingerprint(value):
    return sha(json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False).encode())


def project(spec):
    root = (HOME / spec.get('source', 'compat/cases/' + spec['id'] + '/project')).resolve()
    require(root.is_relative_to(HOME) and (root / 'project.godot').is_file(), root)
    return root


def source_info(spec):
    root = project(spec)
    return {p.relative_to(root).as_posix(): sha(p.read_bytes()) for p in files(root)
            if p.suffix not in ('.log', '.tmp')}


DEFAULTS = dict(physics_hz=60, render_hz=60, seed=771, size=[256,144], dpr=1,
                signals=[], inputs=[], capture=[], epsilon={}, expect=[])
VALID = set(DEFAULTS) | {'pads','seeded','scope','keys','target','aspect','behavior','cadence_ms','times_ms','id','source','frames','watch','screen','compare','fault','name'}
ID = re.compile(r'[a-z][a-z0-9_]*\Z')


def schedule(s, reference=False):
    """Choose input and recording times. Assertions in this mode never use these frame IDs."""
    if 'behavior' not in s:return s
    s=dict(s)
    b=s['behavior']
    if reference:
        s.update(render_hz=b['reference_hz'],cadence_ms=[])
    cadence=s.get('cadence_ms',[])
    require(all(type(n) in (int,float) and 0<n<=1000 for n in cadence),'invalid test clock')
    require(0<b['duration_ms']<=60000 and 1<=s['render_hz']<=240,'invalid test duration')
    times=[0]
    while times[-1]<b['duration_ms']-1e-8:
        t=times[-1]+cadence[(len(times)-1)%len(cadence)] if cadence else len(times)*1000/s['render_hz']
        times.append(t)
        require(len(times)<=15001,'excessive sample count')
    inputs=[]
    for event in b['inputs']:
        frame=next((i+1 for i,t in enumerate(times[:-1]) if t>=event['at_ms']),None)
        require(frame is not None,'input outside session')
        item=dict(event,frame=frame)
        if 'aim' in item:
            # Only the oracle gets these logical coordinates. The browser picks
            # the target from its own previous image and logs the external point.
            require(item['aim'] in ('center','left','inner_right','right','bottom','outer','bar'),'unknown target point')
            w,h=s['size'];x,y=s['screen']
            scale=min(x/w,y/h);left=(x-w*scale)/2;top=(y-h*scale)/2
            if item['aim']=='bar':
                require(max(left,top)>=8*scale,'missing letterbox')
                item['logical']=[-8,h/2] if left>top else [w/2,-8]
            lx,ly=item['logical']
            item['screen']=[left+lx*scale,top+ly*scale]
        inputs.append(item)
    if 'keys' in b:
        s['keys']=[]
        for key in b['keys']:
            n=next((i+1 for i,t in enumerate(times[:-1]) if t>=key['at_ms']),None)
            require(n is not None,'key outside session')
            s['keys'].append(dict(key,frame=n))
    capture=list(range(1,len(times)))
    if b.get('snapshots')=='events':
        # Readbacks follow each local trace. The uninstrumented build replays
        # the exact observed presentation IDs without receiving any game state.
        capture=sorted({1,len(times)-1}|{n for e in inputs+s.get('keys',[])
            for n in (e['frame']-1,e['frame'],e['frame']+1) if 0<n<len(times)})
    s.update(frames=len(times)-1,times_ms=times,capture=capture,inputs=inputs)
    return s


def capture_ids(spec,events):
    if spec.get('behavior',{}).get('snapshots')!='events':return spec['capture']
    return sorted(set(spec['capture'])|{n for e in events for n in (e[0]-1,e[0],e[0]+1)
                                         if 0<n<=spec['frames']})


def validate(s):
    k = s['id']
    require(type(s.get('seeded',False)) is bool and type(s['seed']) is int and abs(s['seed'])<2**53,(k,'seed'))
    b=s.get('behavior',{})
    require(b.get('snapshots','all') in ('all','events'),(k,'unknown snapshot mode'))
    if b.get('snapshots')=='events':
        require(not s.get('cadence_ms') and s['render_hz']==b['reference_hz'],(k,'neighbor images require a controlled presentation rate'))
        require(s['signals'] and not b.get('tracks') and
                all(not e.get('before') or 'input' in e for e in b['sequence']) and
                not any(e.get('image',True) and 'fields' in e and 'change' in e for e in b['sequence']),
                (k,'sparse images need signal or input anchors'))
    require(not set(s)-VALID, (k, 'unknown keys', set(s)-VALID))
    require(ID.fullmatch(k) and ID.fullmatch(s['name']), (k, 'identifier'))
    for key in ('render_hz','physics_hz','frames','dpr'):
        require((type(s[key]) is int or (key=='dpr' and type(s[key]) is float))
                and math.isfinite(s[key]) and s[key]>0, (k,key))
    for key in ('size','screen'):
        require(len(s[key])==2 and all(type(q) is int and q>0 for q in s[key]), (k,key))
    f=s['capture']
    require(f == sorted(set(f)) and all(type(n) is int and 1<=n<=s['frames'] for n in f), (k,'frames'))
    if f:
        policy=s['compare']
        require(policy['kind'] in ('flat','texture','pixel'), (k,'comparison'))
        require(policy.get('reference','logical') in ('logical','native'),(k,'unknown reference surface'))
        if policy.get('reference')=='native':
            w,h=(int(c*s['dpr']+.5) for c in s['screen'])
            require(w*s['size'][1]==h*s['size'][0] and w%s['size'][0]==0 and
                    not s.get('behavior',{}).get('tracks'),(k,'native reference needs uniform integer density'))
        if policy['kind']=='flat':
            require(policy['regions'], (k,'empty regions'))
            for x,y,w,h in policy['regions']:
                require(0<=x<w<=s['size'][0] and 0<=y<h<=s['size'][1], (k,'region'))
    else:
        require('compare' not in s, (k,'comparison without capture'))
    require(s['watch'] and (s['expect'] or s.get('behavior')), (k,'empty observations'))
    if 'behavior' in s:
        seen=set()
        labels={p+':'+n for p,n,_ in s['signals']}
        for ev in s['behavior']['sequence']:
            require(ID.fullmatch(ev['id']) and ev['id'] not in seen,(k,'duplicate anchor'))
            require(sum(key in ev for key in ['signal','input','change'])==1,(k,'ambiguous anchor'))
            if 'signal' in ev:require(ev['signal'] in labels,(k,'unobserved signal'))
            if 'input' in ev:require(ev['input'] in ('down','up'),(k,'invalid input'))
            if 'change' in ev:require(ev['change'] in s['watch'],(k,'unobserved field'))
            if 'after' in ev:
                require(ev['after'] in seen and 0<=ev['drift_ms']<=ev['budget_ms'],(k,'latency budget'))
            require(set(ev.get('fields',{}))<=set(s['watch']),(k,'unknown assertion'))
            seen.add(ev['id'])
        positions={e['id']:i for i,e in enumerate(s['behavior']['sequence'])}
        for inv in s['behavior'].get('invariants',[]):
            require(inv['from'] in seen and inv['until'] in seen and inv['field'] in s['watch'] and
                    positions[inv['from']]<positions[inv['until']] and
                    (('equals' in inv) != (inv.get('monotonic') in ('up','down'))),(k,'invariant'))
        tracks=set()
        for track in s['behavior'].get('tracks',[]):
            m=track['id']
            require(ID.fullmatch(m) and m not in tracks and m not in seen,(k,'duplicate track'))
            require(all(track[t] in seen for t in ('from','starts','until')) and
                    positions[track['from']]<positions[track['starts']]<=positions[track['until']],
                    (k,m,'bad interval'))
            x,y,r,b=track['region']
            require(s['compare']['kind']=='flat' and all(type(i) is int for i in (x,y,r,b))
                    and 0<=x<r<=s['size'][0] and 0<=y<b<=s['size'][1], (k,m,'tracking region'))
            axes=track['axis_fields']
            require(len(axes)==len(set(axes))==2 and set(axes)<=set(s['watch']) and
                    0<=track['tolerance_px']<=0.5,(k,m,'tracking fields or tolerance'))
            if 'rgb' in track:
                require(len(track['rgb'])==3 and all(type(c) is int and 0<=c<=255 for c in track['rgb'])
                        and 0<=track['color_tolerance']<=4,(k,m,'invalid tracking color'))
            tracks.add(m)
        require(seen and any('fields' in v for v in s['behavior']['sequence']),(k,'empty slice'))
    for field,(node,prop) in s['watch'].items():
        require(field and node and prop and all(t.isidentifier() for t in prop.split('.')), (k,field))
    for label,v in s['epsilon'].items():
        require(label in s['watch'] and 0<=v<=0.001, (k,label,'tolerance'))
    for n,field,_ in s['expect']:
        require(field in s['watch'] and 1<=n<=s['frames'], (k,field,'expectation'))
    seen=set()
    for path,sig,count in s['signals']:
        require(count in (0,1,2) and (path,sig) not in seen, (k,path,sig))
        seen.add((path,sig))
    require(s.get('scope','scene') in ('project','scene'),(k,'unknown root scope'))
    require(s.get('aspect','keep') in ('keep','ignore','expand'),(k,'unknown viewport policy'))
    if s.get('aspect')=='expand':
        require(s['screen']==s['size'] and s['dpr']==1,(k,'expand golden needs native window dimensions'))
    picks=[c for c in s['inputs'] if 'aim' in c]
    require(bool(picks)==('target' in s),(k,'missing target or aiming commands'))
    if picks:
        target=s['target']
        require(set(target)=={'rgb','size','tolerance'} and type(target['tolerance']) is int and
                all(type(t) is int for t in target['size']), (k,'invalid target fields'))
        require(len(target['rgb'])==3 and all(type(c) is int and 0<=c<=255 for c in target['rgb'])
                and 0<=target['tolerance']<=10 and len(target['size'])==2 and min(target['size'])>0,
                (k,'invalid target definition'))
        require(all(c['aim'] in ('center','left','inner_right','right','bottom','outer','bar')
                    for c in picks),(k,'unknown target point'))
        require(all(c['frame']-1 in f for c in picks),(k,'previous frame required for picking'))
    for n,device,kind,code,value in s.get('pads',[]):
        require(type(n) is int and 1<=n<=s['frames'] and type(device) is int and 0<=device<=15 and
                type(code) is int and type(value) in (int,float) and
                ((kind=='axis' and 0<=code<4 and -1<=value<=1) or
                 (kind=='button' and 0<=code<=14 and value in (0,1))), (k,'pad input'))
    held=set()
    prior=0
    for cmd in s.get('keys',[]):
        code=cmd['code']
        require(type(code) is int and code>0 and type(cmd['down']) is bool and cmd['key']
                and 1<=cmd['frame']<=s['frames'] and cmd['frame']>=prior
                and (code in held)!=cmd['down'],(k,'keyboard input'))
        if cmd['down']:held.add(code)
        else:held.remove(code)
        prior=cmd['frame']
    require(not held,(k,'unreleased keyboard input'))
    prev=0
    down=False
    for cmd in s['inputs']:
        require(prev<=cmd['frame']<=s['frames'] and cmd['frame']>=1 and cmd['down'] is not down
                and type(cmd['down']) is bool and len(cmd['logical'])==len(cmd['screen'])==2, (k,'input'))
        require(all(type(v) in (int,float) and math.isfinite(v) for v in cmd['logical']+cmd['screen']),
                (k,'nonfinite input'))
        require(all(0<=v<limit for v,limit in zip(cmd['screen'],s['screen'])), (k,'offscreen'))
        prev=cmd['frame']
        down=cmd['down']
    require(not down, (k,'unreleased input'))
    if 'fault' in s:
        fault=s['fault']
        if 'behavior' in s:
            if fault['kind']=='mispoint':
                require(picks and fault['field'] in s['watch'] and type(fault['x']) in (int,float)
                        and math.isfinite(fault['x']) and fault['x']!=0 and
                        any(e['id']==fault['at'] and fault['field'] in e.get('fields',{})
                            for e in s['behavior']['sequence']),(k,'invalid inverse mapping fault'))
            elif fault['kind']=='clip':
                images={e['id'] for e in s['behavior']['sequence'] if 'fields' in e and e.get('image',True)}
                require(s['compare']['kind']=='pixel' and fault.get('width_delta')==-1 and
                        fault['anchors'] and set(fault['anchors'])<images,(k,'invalid clip fault'))
            elif fault['kind']=='sampler':
                images=[e['id'] for e in s['behavior']['sequence'] if 'fields' in e and e.get('image',True)]
                require(images and images==fault['anchors'] and s['compare']['kind']=='texture',
                        (k,'sampler requires all texture milestones'))
            elif fault['kind']=='contact':
                require([fault['node'],'area_entered',1] in s['signals'] and fault['at'] in positions and
                        fault['field'] in s['watch'] and fault['ticks']==1,(k,'contact injection'))
            elif fault['kind']=='desync':
                require(fault['track'] in tracks and fault['frame'] in f and fault['x']!=0,
                        (k,'invalid desync injection'))
            else:
                require(fault['kind']=='response' and fault['delay_ms']>0 and fault['at'] in {e['id'] for e in s['behavior']['sequence'] if 'after' in e},(k,'invalid response injection'))
        else:
            require(fault['kind'] in ('timer','shift','seam') and fault['images'] and
                    set(fault['images'])<=set(f), (k,'unobserved fault'))
    project(s)


def discover():
    cases={}
    for folder in sorted((HERE/'cases').iterdir()):
        if not folder.is_dir() or folder.name.startswith(('_','.')):
            continue
        raw=read(folder/'case.json')
        require(raw['id']==folder.name, (folder,'case id'))
        variants=raw.pop('variants',[{'name':'default'}])
        require(variants, (folder,'empty matrix'))
        for variant in variants:
            require('id' not in variant and 'source' not in variant, 'invalid override')
            s={**DEFAULTS, **raw, **variant}
            s.setdefault('screen',s['size'])
            s=schedule(s)
            validate(s)
            key=raw['id'] + ('' if s['name']=='default' else '.'+s['name'])
            require(key not in cases, 'duplicate case '+key)
            cases[key]=s
    require(cases, 'empty suite')
    return cases
