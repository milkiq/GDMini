"""A case must supply the evidence for an obligation before any coverage is credited."""
from suite import HOME, HERE, read, require


def surface():
    result={}
    for file in (HOME/'features').glob('*.json'):
        feature=read(file)
        for key in feature.get('builtins',{}):
            require(key not in result,'duplicate builtin '+key)
            result[key]='methods'
        for key in feature.get('utilities',{}):
            result['@GlobalScope.'+key]='utilities'
        for owner,body in feature['types'].items():
            for kind in ('methods','properties','readonly','signals','virtuals'):
                for field in body.get(kind,'').split():
                    key=owner+'.'+field
                    require(key not in result, 'duplicate member '+key)
                    result[key]=kind
    return result


def obligations(cases, rules=None):
    api=surface()
    result={}
    members=set()
    used=set()
    if rules is None:
        rules=read(HERE/'requirements.json')
    for name,rule in rules.items():
        groups=rule['groups'].split()
        keys=sorted(k for k,s in cases.items() if s['id'] in groups or k in groups)
        require(groups and all((g in cases or any(s['id']==g for s in cases.values())) for g in groups),
                (name,'missing case',groups))
        require(not set(rule)-{'groups','members','fields','events','visual','fault','inputs','anchors','timed','tracks','picks'},
                (name,'unknown evidence'))
        require(any(rule.get(k) for k in ('fields','events','visual','anchors','timed','fault','tracks')), (name,'no evidence'))
        declared=rule.get('members','').split()
        require(set(declared)<=set(api), (name,'unknown member',set(declared)-set(api)))
        for key in keys:
            s=cases[key]
            events={p+':'+n for p,n,_ in s['signals']}
            require(set(rule.get('fields','').split())<=set(s['watch']),(name,'missing observation',key))
            if rule.get('events'):
                require(events and (rule['events']=='*' or set(rule['events'].split())<=events),(name,'missing hook'))
            if rule.get('visual'):
                require(s['capture'],(name,'no image'))
            if rule.get('inputs'):
                require(s['inputs'] or s.get('keys') or s.get('pads'),(name,'no inputs'))
            if rule.get('picks'):
                require(s.get('target') and set(rule['picks'].split())<={c.get('aim') for c in s['inputs']},
                        (name,'unplanned external target'))
            if rule.get('fault'):
                require(s.get('fault',{}).get('kind')==rule['fault'], (name,'no matching negative control'))
            if rule.get('tracks'):
                require(set(rule['tracks'].split())<={t['id'] for t in s['behavior'].get('tracks',[])},
                        (name,'missing visual track'))
            if rule.get('anchors') or rule.get('timed'):
                seq=s['behavior']['sequence']
                require(set(rule.get('anchors','').split())<={e['id'] for e in seq},(name,'missing anchor'))
                require(set(rule.get('timed','').split())<={e['id'] for e in seq if 'after' in e},
                        (name,'untimed milestone'))
        members.update(declared)
        used.update(keys)
        result[name]=dict(rule=rule,keys=keys)
    require(used==set(cases), ('case without obligation',set(cases)-used))
    require(set(api)==members, ('members without obligation',set(api)-members))
    return result


def coverage(cases,rules,results,work):
    api=surface()
    rows={}
    met=set()
    for name,link in rules.items():
        rule=link['rule']
        missing=[]
        for k in link['keys']:
            r=results.get(k)
            if not r or not r.get('passed'):
                missing.append(k)
                continue
            folder=work/k
            selected={v.rsplit('@',1)[0] for v in read(folder/'build.json')['bindings']}
            missing.extend(k+' unlinked '+method for method in rule.get('members','').split()
                           if api[method] in ('methods','utilities') and method not in selected)
            observed={row[3] for row in read(folder/'js/events.json')}
            wanted=rule.get('events','')
            if wanted and (not observed or (wanted!='*' and not set(wanted.split())<=observed)):
                missing.append(k+' signal not emitted')
            for tid in rule.get('tracks','').split():
                t=r['compatibility'].get('tracks',{}).get(tid)
                if not t or t['actual']['samples']<2 or t['reference']['samples']<2:
                    missing.append(k+' unverified visual track '+tid)
            if rule.get('picks'):
                observed_points=read(folder/'js/environment.json').get('picks',[])
                for aim in rule['picks'].split():
                    if {p['down'] for p in observed_points if p['aim']==aim}!={False,True}:
                        missing.append(k+' incomplete visual pick '+aim)
            if rule.get('visual') and not r['compatibility']['metrics']:
                missing.append(k+' missing image')
            if rule.get('fault') and not r.get('injection',{}).get('passed'):
                missing.append(k+' undetected mutation')
        if not missing:met.add(name)
        rows[name]=dict(keys=link['keys'],passed=not missing,missing=missing)
    dependencies={member:sorted(name for name,link in rules.items() if member in link['rule'].get('members','').split())
                  for member in api}
    credited=sorted(k for k,links in dependencies.items() if links and all(name in met for name in links))
    return dict(required=len(rows),satisfied=len(met),declared=len(api),associated=len(credited),
                unverified=sorted(set(api)-set(credited)),behaviors=rows,members=dependencies)
