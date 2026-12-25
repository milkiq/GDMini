"""Trusted external project only. Reproduce a first-stage journey by input, never game callbacks."""
import argparse
from collections import Counter
from copy import deepcopy
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

TESTS=Path(__file__).resolve().parent
sys.path.insert(0,str(TESTS.parent/'build'))
import source
from source import HOME, PIN, STOCK, read, save, sha

PLAN=TESTS/'p6_application_motion.json'
PROBE=TESTS/'p6_application_motion.gd'
SCRIPT=TESTS/'p6_application_motion.mjs'


def require(value,*detail):
    if not value:raise AssertionError(detail)


def diagnostics(text):
    """Keep the pinned editor's complete log. Never suppress a game script failure."""
    errors=source.frontend_errors(text,True)
    ca='ERROR: Failed to read the root certificate store.'
    if 'platform/windows/os_windows.cpp:' in text and 'Loaded builtin CA certificates' in text and errors.count(ca)==1:
        errors.remove(ca)
    # Quitting mid-game can leave active resources in the stock dummy renderer.
    # The runtime does not call into scripts to try to force out-of-band cleanup.
    if 'Leaked instance:' in text:
        dummy=r"ERROR: \d+ RID allocations of type 'PN13RendererDummy14TextureStorage12DummyTextureE' were leaked at exit\."
        errors=[s for s in errors if not re.fullmatch(dummy,s)]
        cleanup=re.search(r'at: cleanup \(core/object/object.cpp:\d+\)(.*)',text,re.S)
        if cleanup:
            path='ERROR: Cannot get path of node as it is not in a scene tree.'
            for match in re.finditer(re.escape(path)+r'\s+at: get_path \(scene/main/node.cpp:\d+\)',cleanup[1]):
                if path in errors:errors.remove(path)
    for match in re.finditer(r'(ERROR: \d+ resources still in use at exit\.)\s+at: clear \(core/io/resource.cpp:\d+\)',text):
        if match[1] in errors:errors.remove(match[1])
    issues=[]
    inactive='ERROR: Player is inactive. Call play() before requesting get_stream_playback().'
    pattern=(r"(SCRIPT ERROR: Attempt to call function '([^']+)' in base 'null instance' on a null instance\.)"
             r"\s+at: (?:\w+\.)?(\w+) \((res://[^\n]+):(\d+)\)")
    previous_end=0
    for match in re.finditer(pattern,text):
        errors.remove(match[1])
        issues.append(dict(code='NULL_RECEIVER',script=match[4],method=match[3],line=int(match[5]),member=match[2]))
        previous=text[previous_end:match.start()].rsplit(inactive,1)
        previous_end=match.end()
        if len(previous)==2 and inactive in errors and re.match(
                r'\s+at: get_stream_playback \(scene/audio/audio_stream_player_internal.cpp:323\)'
                r'\s+GDScript backtrace \(most recent call first\):\s+\[0\] '
                +re.escape(match[3]+' ('+match[4]+':'+str(int(match[5])-1)+')'),previous[1]):
            errors.remove(inactive)
    return dict(unexpected=errors,diagnostics=issues,counts=dict(Counter(s.strip() for s in text.splitlines()
                                            if 'ERROR:' in s or 'WARNING:' in s)))


def baseline(original,out,plan,import_settings=None):
    for binary in (STOCK,STOCK.with_name(STOCK.name.replace('_console',''))):
        require(sha(binary.read_bytes())==PIN['editor'][binary.name],'Godot version mismatch',binary)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        folder=Path(tmp)
        project=folder/'project'
        source.stage(original,project,True)
        for file in ('__motion.gd','__motion_plan.json'):
            require(not (project/file).exists(),'Reserved observer file',file)
        source.import_assets(project,folder/'editor',import_settings)
        shutil.copyfile(PROBE,project/'__motion.gd')
        shutil.copyfile(PLAN,project/'__motion_plan.json')
        profile=folder/'profile'
        profile.mkdir()
        frames=plan['warmup_ticks']+plan['wait_limit']+sum(m['ticks'] for m in plan['moves'])+120
        args=[STOCK,'--headless','--verbose','--path',project,'--script','res://__motion.gd',
              '--log-file',folder/'run.log','--resolution','x'.join(map(str,plan['viewport'])),
              '--fixed-fps',str(plan['physics_fps']),'--quit-after',str(frames)]
        proc=subprocess.run(args,cwd=project,capture_output=True,timeout=145,
                            env=dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile)),
                            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        text=(proc.stdout+proc.stderr).decode('utf8','replace')
        (out/'stock.log').write_text(text,'utf8')
        report=diagnostics(text)
        save(out/'stock-diagnostics.json',report)
        data=project/'.godot/motion.json'
        require(data.is_file(),'Stock probe stopped before its first observation',out/'stock.log')
        native=read(data)
        require('Godot Engine v'+PIN['editor_version'] in text,'Unexpected editor',out/'stock.log')
        require(proc.returncode==0 and not report['unexpected'],'Stock run failed',report['unexpected'][:4])
        native['observer']=identity()
        native['diagnostics']=report['diagnostics']
        save(out/'stock.json',native)
        return native


def identity():
    return dict(godot=PIN['editor_version'],probe=sha(PROBE.read_bytes()),plan=sha(PLAN.read_bytes()))


def normalized(data):
    return [{k:issue[k] for k in ('code','script','method','line','member')} for issue in data['diagnostics']]


def validate(data,plan):
    require(data['status']=='complete',data['status'])
    require(normalized(data)==plan.get('expected_diagnostics',[]),'Changed script diagnostics',data.get('diagnostics'))
    require(data['display']==plan['viewport'] and data['physics_fps']==plan['physics_fps'],'Timing or display mismatch')
    labels=['menu','mounted','limits','dialogue','tutorial','playing']+[m['id'] for m in plan['moves']]
    rows=data['events']
    require([r['id'] for r in rows]==labels,'Unexpected transition sequence',[r['id'] for r in rows])
    require(data['advances']>0 and all(x.get('button') for x in (rows[0],rows[3],rows[4])),'Menu or dialogue skipped')
    require(all(a['ticks']<=b['ticks'] for a,b in zip(rows,rows[1:])),'Non-monotonic ticks')
    require(all(r['actor']['shapes'] and 'post_idle' in r for r in rows[1:]),'Missing collider/idle observation')
    require(rows[2]['camera']['limits']!=[-10000000,-10000000,10000000,10000000],'Limits not applied')
    start=rows[5]
    for previous,row,move in zip(rows[5:],rows[6:],plan['moves']):
        duration=row['ticks']-previous['ticks']
        window=row['interval']
        changes=window['transitions']
        require(window['duration']==duration and row['keys']==move['keys'],'Input duration',row['id'])
        require(changes[0][0]==1 and changes[-1][1]==row['actor']['slides']==len(row['contacts']),'Contact trace',row['id'])
        require(all(t<=duration and count>=0 for t,count in changes),'Invalid contact timeline',row['id'])
        require(all(a[0]<b[0] and a[1]!=b[1] for a,b in zip(changes,changes[1:])),'Repeated transition',row['id'])
        if move.get('contact')=='first':
            require(0<duration<=move['ticks'] and changes[-1][0]==duration and changes[-1][1]>0
                    and all(not count for _,count in changes[:-1]),'Expected first contact',row['id'])
        else:
            require(duration==move['ticks'],'Unexpected input interval',row['id'])
        if move.get('contact')=='none':require(changes==[[1,0]],'Unexpected contact',row['id'])
        if move.get('contact')=='held':require(all(count>0 for _,count in changes),'Lost contact',row['id'])
        if not move['keys']:
            require(row['actor']['position']==previous['actor']['position'],'Motion after release',row['id'])
    require(any(r['actor']['position']!=start['actor']['position'] for r in rows[6:]),'Actor never moved')
    require(any(r['camera']['position']!=start['camera']['position'] for r in rows[6:]),'Camera never followed')


def compare(native,actual):
    """Compare shared checkpoints. Async startup is ordered, motion uses exact input durations."""
    report=dict(differences=[],maxima={},numbers=0,timeline=[],dialogue_clicks=[native['advances'],actual['advances']])
    def error(path,x,y):
        report['differences'].append(dict(path=path,stock=x,js=y))

    def visit(where,x,y):
        if isinstance(x,dict) and isinstance(y,dict):
            if x.keys()!=y.keys():error(where,sorted(x),sorted(y))
            for k in x:
                if k in y:visit(where+'.'+k,x[k],y[k])
        elif isinstance(x,list) and isinstance(y,list):
            if len(x)!=len(y):error(where+'.length',len(x),len(y))
            for k,(a,b) in enumerate(zip(x,y)):visit(where+'['+str(k)+']',a,b)
        elif type(x) in (int,float) and type(y) in (int,float):
            report['numbers']+=1
            delta=abs(x-y)
            # Only menu parallax can vary by an idle update at entry. Do not
            # let that tolerance apply to gameplay, physics counts or limits.
            tolerance=.001
            if where.startswith('menu.button.center'):tolerance=.75
            elif any(k in where for k in ('.keys[','.limits[','.slides','.interval.','.shape')) and '.shapes[' not in where:
                tolerance=0
            elif where.endswith(('.rotation','.fraction')) or '.zoom[' in where:tolerance=.00001
            group=where.split('.',1)[-1].split('[',1)[0]
            report['maxima'][group]=max(report['maxima'].get(group,0),delta)
            if not math.isfinite(delta) or delta>tolerance:error(where,x,y)
        elif type(x)!=type(y) or x!=y:error(where,x,y)

    report['observed_diagnostics']=normalized(native)
    visit('diagnostics',normalized(native),normalized(actual))
    visit('scene',native['scene'],actual['scene'])
    for left,right in zip(native['events'],actual['events']):
        label=left['id']
        tick=dict(event=label,stock=left['ticks'],js=right['ticks'])
        if 'interval' in left:tick.update(duration=left['interval']['duration'],slides=left['actor']['slides'])
        report['timeline'].append(tick)
        visit(label,{k:v for k,v in left.items() if k!='ticks'},{k:v for k,v in right.items() if k!='ticks'})
    report['status']='failed' if report['differences'] else 'passed'
    return report


def sensitivity(baseline_data,plan):
    """Mutations must fail without requiring a second native run or a game fixture in git."""
    require(compare(baseline_data,baseline_data)['status']=='passed','Self-comparison')
    for path in [('actor','position',0),('actor','shapes',0,2),('camera','center',1),
                 ('camera','limits',2),('actor','slides'),('post_idle','canvas',0)]:
        altered=deepcopy(baseline_data)
        field=altered['events'][6]
        for k in path[:-1]:field=field[k]
        field[path[-1]]+=1
        require(compare(baseline_data,altered)['status']=='failed','Mutation accepted',path)
    for field,value in [('ticks',baseline_data['events'][6]['ticks']+7),('keys',[])]:
        altered=deepcopy(baseline_data)
        altered['events'][6][field]=value
        try:validate(altered,plan)
        except AssertionError:continue
        raise AssertionError('Input mutation accepted '+field)
    for field in ('shape','normal'):
        altered=deepcopy(baseline_data)
        hit=next(row for row in altered['events'] if row.get('contacts'))['contacts'][0]
        if field=='normal':hit[field][0]+=.01
        else:hit[field]+=1
        require(compare(baseline_data,altered)['status']=='failed','Contact mutation accepted',field)
    altered=deepcopy(baseline_data)
    for row in altered['events']:
        if not row.get('contacts'):continue
        row['interval']['duration']+=7
        row['interval']['transitions'][-1][0]+=7
        break
    require(compare(baseline_data,altered)['status']=='failed','Delayed impact accepted')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    src=parser.add_mutually_exclusive_group(required=True)
    src.add_argument('--project',type=Path,help='Trusted project. Its editor plugins run in a disposable copy.')
    src.add_argument('--native',type=Path,help='Reuse stock.json from a previous baseline run.')
    parser.add_argument('--module',type=Path,help='payload/game.mjs, with sibling report/linked.json for audio.')
    parser.add_argument('--touch',action='store_true',help='Use the exported touch layout v2 for all module inputs.')
    parser.add_argument('--import-settings',type=Path)
    args=parser.parse_args()
    if args.touch and not args.module:parser.error('--touch requires --module')
    out=args.out.resolve()
    if args.project and out.is_relative_to(args.project.resolve()):
        parser.error('Use a directory outside the external project')
    out.mkdir(parents=True,exist_ok=True)
    if any(out.iterdir()):parser.error('Output directory must be empty')
    plan=read(PLAN)
    source.CACHE=out
    native=baseline(args.project.resolve(),out,plan,args.import_settings) if args.project else read(args.native)
    require(native.get('observer')==identity(),'Stale observation, run with --project')
    validate(native,plan)
    sensitivity(native,plan)
    if not args.module:
        print('Baseline only,',len(native['events']),'events, 11 negative controls. No module compared.')
        return
    result=out/'js.json'
    proc=subprocess.run(['node',SCRIPT,args.module.resolve(),result,PLAN,*(['--touch'] if args.touch else [])],
                        cwd=HOME,timeout=150,capture_output=True)
    (out/'js.log').write_bytes(proc.stdout+proc.stderr)
    require(proc.returncode==0,'Module replay stopped',out/'js.log')
    actual=read(result)
    validate(actual,plan)
    if args.touch:
        require(actual['touch']['taps']==actual['advances']+2 and actual['touch']['gestures']>1
                and actual['touch']['overlay_frames']>0,'Missing touch input evidence')
    comparison=compare(native,actual)
    save(out/'comparison.json',comparison)
    require(not comparison['differences'],'Motion differences',comparison['differences'][:4],out/'comparison.json')
    print('PASS',len(actual['events']),'events,',comparison['numbers'],'numeric fields, 11 negative controls,',
          len(comparison['observed_diagnostics']),'matching script diagnostics')


if __name__=='__main__':main()
