"""Nonexecuting inventory. Text declarations across the whole directory, NOT runtime reachability."""
from pathlib import Path
from collections import Counter,defaultdict
from source import HOME,upfront,save,read,settings
import sys,re
def inventory(project):
    enabled=set()
    for p in sorted((HOME/'features').glob('*.json')):
        enabled.update(k for k,v in read(p)['types'].items() if not v.get('abstract'))
    stats=defaultdict(Counter);samples={}
    for path in sorted(project.rglob('*.tscn')):
        rel=path.relative_to(project)
        if any(x.startswith('.') for x in rel.parts):continue
        group='addons' if rel.parts[0]=='addons' else 'project'
        stats[group]['files']+=1
        for i,line in enumerate(path.read_text('utf-8-sig',errors='replace').splitlines(),1):
            if not line.startswith('[node '):continue
            m=re.search(r'\btype="([A-Za-z0-9_]+)"',line)
            if not m:
                stats[group]['no_explicit_type']+=1;continue
            t=m[1];stats[group][t]+=1
            if t not in enabled:samples.setdefault((group,t),rel.as_posix()+':'+str(i))
    result={'method':'textual inventory, includes unused scenes, ignores binary scenes and generated nodes. A known class need not support its properties or behavior.',
            'startup':upfront(project),'groups':{}}
    for scope,items in sorted(stats.items()):
        files=items.pop('files',0);inst=items.pop('no_explicit_type',0)
        result['groups'][scope]={'files':files,'untyped_or_instance':inst,'typed_declarations':sum(items.values()),
            'types':len(items),'recognized_types':sorted(t for t in items if t in enabled),
            'outside_profile':[dict(type=t,count=n,example=samples[scope,t]) for t,n in items.most_common() if t not in enabled],
            'all_counts':dict(items.most_common())}
    return result
if __name__=='__main__':
    project=Path(sys.argv[1]).resolve();report=Path(sys.argv[2]).resolve()
    if report.is_relative_to(project):raise SystemExit('Use a report path outside the input project.')
    r=inventory(project);save(report,r)
    for k,v in r['groups'].items():print(k,v['files'],v['types'],v['recognized_types'],[x['type'] for x in v['outside_profile'][:7]])
