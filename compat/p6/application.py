"""Opt-in external project acceptance. Keep proprietary content out of public fixtures.

All names, resource scopes, button traces and stock diagnostics under this job
belong to the application test. Nothing is injected into the exported game.
"""
from pathlib import Path
import argparse
import json
import os
import subprocess
import sys

from evidence import HOME, PIN, need, read, save, sha, verify_archive,bitmap
from PIL import ImageChops,ImageStat
import hosts
import source
from link import link
from cli import build_payload,tree_hash

BASE=Path(__file__).resolve().parent
TESTS=HOME/'tests'
POLICY=TESTS/'application'
IMPORT_SETTINGS=POLICY/'import.json'
TARGETS=('douyin','wechat','taptap','browser','module')
PY=[sys.executable,'-B','-X','utf8']
sys.path.insert(0,str(TESTS))
import p6_application_motion as motion
import p6_script_playback as playback


def signature(project):
    manifest={f.relative_to(project).as_posix():sha(f.read_bytes()) for f in source.files(project)}
    return dict(count=len(manifest),sha256=sha(json.dumps(manifest,sort_keys=True).encode()))


def execute(cmd,timeout=600):
    subprocess.run(cmd,cwd=HOME,check=True,timeout=timeout,env={
        **os.environ,'PYTHONUTF8':'1','PW_CORE':os.getenv('PW_CORE',str(HOME/'compat/node_modules/playwright-core'))})


def export(project,out):
    source.toolcheck()
    rules=read(POLICY/'compact.json')
    scope=read(POLICY/'resources.json')
    layout=read(POLICY/'touch.json')
    raw,events,errors=source.extract(project,True,(),scope,import_settings=IMPORT_SETTINGS)
    need(not errors,errors[:5])
    need(raw['scenes'] and raw['scripts'] and raw['scriptProfile']['retained']==len(events),
         'missing scripts or scene capture')
    print('Stock capture',len(raw['scenes']),len(raw['scripts']),len(events),flush=True)
    summary=dict(scenes=len(raw['scenes']),scripts=len(raw['scripts']),functions=len(events),
                 capture=sha(json.dumps([raw,events],ensure_ascii=False,sort_keys=True).encode()),
                 stock=PIN['editor_version'],sdk=tree_hash()[0])
    save(out/'capture.json',summary)
    # Measurements use the identical source capture. The reference has
    # package data tables but no media policy or physical startup packages.
    for profile,policy,targets in [('lossless',dict(version=1,packages=[]),['douyin']),
                                   ('compact',rules,TARGETS)]:
        ir,files,issues=link(project,raw,events,layout=layout,rules=policy)
        need(not issues,issues[:5])
        for target in targets:
            game=out/profile/target
            game.mkdir(parents=True)
            members=build_payload(game,target,ir,files,'canvas2d' if target=='module' else 'webgl2',policy)
            print('Built',profile,target,len(members),sum(r['bytes'] for r in members.values()),flush=True)


def observe(out):
    jobs=[]
    for target in TARGETS:
        if target=='module':continue
        jobs.append({'dir':str(out/'compact'/target),'dest':str(out/'play'/target)})
    jobs.append({'dir':str(out/'lossless/douyin'),'dest':str(out/'play/lossless')})
    save(out/'play-input.json',jobs)
    execute(['node',BASE/'application.cjs',out/'play-input.json'],1000)


def sdk_checks(out):
    sdk=out/'sdk'
    sdk.mkdir()
    if os.getenv('GDMINI_RSPUCK'):
        hosts.compile_douyin(os.environ['GDMINI_RSPUCK'],out/'compact/douyin',sdk/'douyin')
    if os.getenv('GDMINI_TAPTAP'):
        hosts.check_taptap(os.environ['GDMINI_TAPTAP'],out/'compact/taptap',sdk)


def review_sdk(out,required):
    sdk=out/'sdk'
    checks={'douyin':None,'wechat':None,'taptap':None,'physical_device':None}
    if (sdk/'douyin').is_dir():
        result=hosts.review_douyin(out/'compact/douyin',sdk/'douyin')
        members=result.pop('members')
        groups=read(out/'compact/douyin/payload/game.json')['subpackages']
        result['installed']={g['name']:sum(r['bytes'] for k,r in members.items() if k.startswith(g['root']))
                             for g in groups}
        need(result['main']+sum(result['installed'].values())==result['total'],'missing compiler assets')
        need(result['main']<4_000_000 and result['total']<=20_000_000 and
             max(result['installed'].values())<=4_000_000,'compiled size guard')
        checks['douyin']=result
    if (sdk/'taptap.json').is_file():
        checks['taptap']=hosts.review_taptap(out/'compact/taptap',sdk)
    for key in required:need(checks.get(key),('missing requested application SDK',key))
    return checks


def review_motion(out,name='motion'):
    folder=out/name
    native=read(out/'motion/stock.json')
    check=read(folder/'js.json')
    need(native['observer']==motion.identity(),'observation source changed')
    plan=read(motion.PLAN)
    for result in (native,check):motion.validate(result,plan)
    diff=motion.compare(native,check)
    need(not diff['differences'] and diff==read(folder/'comparison.json'),'motion report')
    need(len(diff['timeline'])==20 and diff['numbers']>=708 and
         all(diff['maxima'][k]==0 for k in ('actor.position','actor.velocity','contacts','interval.duration')),
         'incomplete contact comparison')
    if name=='touch':
        record=check.get('touch',{})
        need(record.get('taps')==12 and record.get('gestures',0)>1 and record.get('overlay_frames',0)>0,
             'touch profile was not exercised')
    return dict(events=len(diff['timeline']),numbers=diff['numbers'],maxima=diff['maxima'],touch=check.get('touch'),
                diagnostics=diff['observed_diagnostics'])


def review_dialogue(out,delivery):
    folder=out/'dialogue'
    expected,observed=read(folder/'official.json'),read(folder/'js.json')
    summary=read(folder/'summary.json')
    playback.compare(observed,expected)
    boot=read(folder/'boot.json')
    need(summary['module_hash']==sha((out/'compact/module/payload/game.mjs').read_bytes()),'stale dialogue binary')
    need(boot==summary['boot'] and boot['mode']=='packages' and sorted(boot['mounts'])==sorted(delivery['startup']),
         'unverified boot packages')
    rows=[r for r in delivery['files'].values() if 'notice' not in r['roles']]
    need(boot['reads']==len(rows) and boot['bytes']==sum(r['bytes'] for r in rows),'missed a startup file')
    need(summary['status']=='pass' and summary['events']==46 and len(observed)==6 and
         sum(len(r[1]) for r in observed)==20,'incomplete dialogue')
    return {k:summary[k] for k in ('events','resources','lines','chapters','balloon_checkpoints','boot')}


def compare_frames(ref,game):
    """Mean absolute channel error. Project visuals have animated HUD, camera
    noise, parallax and aim from the OS pointer. Keep independent pixel gates
    for both HUD regions so a flipped subviewport cannot average away."""
    def mean(image):return sum(ImageStat.Stat(image).mean)/3
    stats={}
    for name in ('menu','dialogue','tutorial','playing','shot','notice'):
        a,b=[bitmap(folder/(name+'.png'),[960,540]).convert('RGB') for folder in (ref,game)]
        difference=ImageChops.difference(a,b)
        if name=='menu':
            # Stock display mouse coordinates are desktop-relative. Test
            # coverage and layout coarsely here, not pixel identity.
            error=[]
            for x in range(0,960,120):
                for y in range(0,540,108):
                    box=(x,y,x+120,y+108)
                    one,two=(ImageStat.Stat(im.crop(box)).mean for im in (a,b))
                    error.extend(abs(i-j) for i,j in zip(one,two))
            stats['menu_block_mean']=round(sum(error)/len(error),4)
            need(stats['menu_block_mean']<24,(game,'menu composition',stats))
            continue
        stats[name]=round(mean(difference),4)
        limit={'dialogue':6,'tutorial':5,'playing':6,'shot':15,'notice':15}[name]
        need(stats[name]<limit,(game,name,stats))
        if name in ('playing','shot','notice'):
            for key,region,maximum in [('health',(254,458,628,535),12),('clock',(744,0,866,64),16)]:
                area=round(mean(difference.crop(region)),4)
                stats[name+'_'+key]=area
                need(area<maximum,(game,name,key,area))
    return stats


def review_observations(out):
    official=read(out/'reference/diagnostics.json')
    need(not official['unexpected'] and any(i['code']=='NODE_MOVE_CHILD' and i['line']==98
        for i in official['diagnostics']),'no matching stock projectile diagnostic')
    results={}
    for key in ('browser','douyin','taptap','wechat','lossless'):
        folder=out/'play'/key
        game=out/'lossless/douyin' if key=='lossless' else out/'compact'/key
        data=read(folder/'observed.json')
        report=read(game/'report/packages.json')
        need(data['target']==report['target'] and data['passed'] and not data['failures'],(key,'unfinished playthrough'))
        e=data['evidence']
        need(not e['errors'] and e['clips']>0,(key,'delivery failed'))
        routes=report.get('startup',[]) if key!='browser' else []
        need(sorted(e['mounts'])==sorted(routes),(key,'wrong mounts'))
        # SDK adapters may decode a native image via its package path after
        # the binary integrity check. Keep the two I/O counts distinct.
        files={r['path']:r['bytes'] for r in report['files'].values() if 'notice' not in r['roles']}
        if key!='browser':
            files.update({g['root']+'game.js':8 for g in report['subpackages']})
        need(sorted(row[0] for row in e['reads'])==sorted(files),(key,'binary delivery inventory'))
        inventory=hosts.inventory(game/'payload')
        for row in data['reads']:
            need(row['bytes']==inventory[row['key']]['bytes'],(key,'resource byte count',row['key']))
        events=e['events']
        marks=events['first']
        required=['menu','actor','dialogue','tutorial','playing']
        need(all(marks[b]['frame']>marks[a]['frame'] for a,b in zip(required,required[1:])),(key,'event order'))
        need(marks['menu']['frame']<=events['clicks'][0]['frame']<marks['actor']['frame'] and
             marks['playing']['frame']<events['clicks'][-1]['frame']<=min(marks[name]['frame'] for name in ('spent','shot')),
             (key,'gameplay response did not follow input'))
        charge=events['release']['ms']-events['press']['ms']
        need(630<=charge<=950 and events['press']['frame']<events['release']['frame']<=marks['shot']['frame']
             <marks['notice']['frame'],(key,'incorrect charge, release or notice order'))
        diagnostics=[]
        for args in events['notifications']:
            need(len(args)==1 and isinstance(args[0],dict),(key,'browser error',args))
            diag=args[0]
            expected=any(all(diag.get(k)==v for k,v in issue.items()) for issue in official['diagnostics'])
            # Audio-thread timing controls which expired playback is observed.
            # Only accept these exact additional sites from extended stock runs.
            need(expected or (diag.get('code')=='NULL_RECEIVER' and
                 (diag.get('script'),diag.get('line'),diag.get('method')) in (
                     ('res://stage/test_stage.gd',33,'switch_clip'),('res://stage/test_stage.gd',37,'switch_button_clip'),
                     ('res://scene/bee/bees/common/bee.gd',84,'switch_clip'),
                     ('res://scene/enemy/enemy.gd',121,'switch_clip')) and
                 diag.get('member')=='switch_to_clip_by_name'),(key,'unexpected script diagnostic',diag))
            diagnostics.append(diag['line'])
        need(diagnostics.count(98)==1,(key,'projectile diagnostics',diagnostics))
        results[key]=dict(scope=data['scope'],submitted=list(marks),notifications=diagnostics,charge_ms=round(charge,2),
                          images=compare_frames(out/'reference',folder),
                          distinct_bytes=sum(inventory[k]['bytes'] for k in {r['key'] for r in data['reads']}),
                          io_bytes=sum(r['bytes'] for r in data['reads']),binary_bytes=sum(files.values()),
                          audio_starts=e['clips'],clicks=len(events['clicks']))
    return results


def review(out,required=()):
    capture=read(out/'capture.json')
    need(capture['sdk']==tree_hash()[0] and capture['stock']==PIN['editor_version'],'different toolchain')
    before=read(out/'before.json')
    need(before==read(out/'after.json'),'external source drift')
    compact=out/'compact'
    report=read(compact/'douyin/report/packages.json')
    graph=read(compact/'douyin/report/linked.json')['graph']
    result={t:verify_archive(compact/t) for t in TARGETS}
    reference=verify_archive(out/'lossless/douyin')
    need(len({r['digest'] for r in result.values()})==1,'inconsistent linked graphs')
    need(graph==read(out/'lossless/douyin/report/linked.json')['graph'],'changed dependency graph')
    need(report['rules']==read(POLICY/'compact.json') and report['startup'] and
         all(x['package']=='main' for x in report['resources'].values()),'startup policy changed')
    for key in TARGETS:
        layout=read(compact/key/'report/packages.json')
        need(layout['startup_bytes']==layout['total_bytes'] and layout['media']==report['media'] and
             all(b['over']==0 for b in layout['budgets']),('startup delivery',key))
    media=report['media']
    need(media['saved']==media['before']-media['after']>0 and
         reference['total']>result['douyin']['total'] and
         not any(row.get('alpha_delta') for row in media['encodings']),'delivery quality or size')
    optim=[row for row in media['encodings'] if row['status']=='optimized']
    stats=dict(before=media['before'],after=media['after'],saved=media['saved'],
               images=sum(r['kind']=='Texture2D' for r in optim),audio=sum(r['kind']!='Texture2D' for r in optim))
    return dict(source=before,capture=capture,resources=len(graph),lossless=reference,compact=result,
                stock_diagnostics=read(out/'reference/diagnostics.json'),
                media=stats,startup=report['startup_bytes'],decoded_estimate=sum(g['decoded_bytes'] for g in report['packages'].values()),
                sdks=review_sdk(out,required),motion=review_motion(out),touch=review_motion(out,'touch'),
                dialogue=review_dialogue(out,report),
                play=review_observations(out))


def run(project,out):
    need(not out.is_relative_to(project) and (project/'project.godot').is_file(),'invalid output or project')
    out.mkdir(parents=True,exist_ok=False)
    before=signature(project)
    save(out/'before.json',before)
    try:
        export(project,out)
        sdk_checks(out)
        entry=out/'compact/module/payload/game.mjs'
        policy=['--import-settings',IMPORT_SETTINGS]
        execute(PY+[TESTS/'p6_script_playback.py','--trusted-project',project,'--module',entry,'--out',out/'dialogue',*policy])
        execute(PY+[TESTS/'p6_application_motion.py',out/'motion','--project',project,'--module',entry,*policy])
        execute(PY+[TESTS/'p6_application_motion.py',out/'touch','--native',out/'motion/stock.json','--module',entry,'--touch'])
        execute(PY+[TESTS/'p6_application_visual.py',out/'reference','--project',project,*policy])
        observe(out)
    finally:
        after=signature(project)
        save(out/'after.json',after)
        need(before==after,'source files changed')
    report=review(out)
    save(out/'acceptance.json',report)
    print('External acceptance',report['capture'],report['sdks'],flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('out',type=Path)
    p.add_argument('--project',required=True,type=Path,help='Trusted project including enabled editor plugins')
    args=p.parse_args()
    run(args.project.resolve(),args.out.resolve())
