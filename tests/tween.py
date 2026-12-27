"""Compare custom time steps, queue boundary signals, actual pixels and unsupported GDScript."""
import argparse,json
from copy import deepcopy
from p5_shared import TESTS,Path,compile_case,oracle,replay,compare,read,save,link,build_payload
from source import Unsupported,PIN
project=TESTS/'fixtures/tween'
steps=TESTS/'tween_steps.json'


def rejection(raw,trace,label):
    copy=deepcopy(trace)
    events=next(row['events'] for row in copy if row['events'][0].get('function_name')=='_ready')
    def call(name):return next(e for e in events if isinstance(e.get('method'),dict) and e['method']['name']==name)
    def constant(method,slot):
        arg=call(method)['arguments'][slot]
        return next(e['constant'] for e in events if e['op']=='add_or_get_constant' and e['out']==arg['i'])
    if label=='dynamic':call('tween_property')['arguments'][1]=call('tween_property')['arguments'][0]
    if label=='unknown':constant('tween_property',1)['v']='unknown'
    if label=='nested':constant('tween_property',1)['v']='position:y:x'
    if label=='forbidden':constant('tween_property',1)['v']='__proto__'
    if label=='incompatible':constant('tween_property',1)['v']='visible'
    if label=='transition':constant('set_trans',0)['v']='99'
    if label=='ease':constant('set_ease',0)['v']='27'
    if label=='callback':call('tween_callback')['arguments'][0]=call('tween_property')['arguments'][0]
    try:issues=link(project,raw,copy,('tween',) if label=='profile' else ())[2]
    except Unsupported as ex:issues=[ex.issue]
    assert issues,(label,'unexpected success')
    return issues[0]['code']


def run(dest,visual):
    module,ir,raw,trace=compile_case(project,dest)
    assert {f['id'] for f in ir['features']}=={'tween','core','canvas','tint','polygon','signals'}
    actions=read(steps)
    args=[json.dumps(actions)]
    expected=oracle(project,(TESTS/'tween_oracle.gd').read_text('utf8'),args)
    got=replay(module,(TESTS/'tween_replay.mjs').read_text('utf8'),args)
    save(dest/'stock.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert len(got)==len(actions)+1 and got[-1]['ok'] is False and got[-2]['ok'] is True
    assert got[-1]['counts']==[2,8,1,1] and got[-2]['events'][-1]==['done',False,True]
    invalid={'profile':'MODULE_DISABLED','unknown':'MISSING_PROPERTY','nested':'ANIMATION_PATH',
             'dynamic':'TWEEN_PATH','forbidden':'SYMBOL','incompatible':'TWEEN_TYPE',
             'transition':'TWEEN_OPTION','ease':'TWEEN_OPTION','callback':'TWEEN_CALLBACK'}
    rejected={name:rejection(raw,trace,name) for name in invalid}
    assert rejected==invalid,(invalid,rejected)
    out=dest/'douyin';out.mkdir()
    build_payload(out,'douyin',ir,{},'canvas2d')
    included=read(out/'report/modules.json')
    assert 'dist/tween.js' in included and 'dist/raster.js' in included
    assert not {'dist/animation-player.js','dist/animation.js','dist/webgl.js','dist/resources.js',
                'dist/tween-values.js','dist/space-math.js'}&set(included)
    code=(out/'payload/game.js').read_text('utf8')
    assert not any(marker in code for marker in ('AwaitTweener','SubtweenTweener','MethodTweener',
                                                'Invalid tween interpolator','Unsupported tween array'))
    report=dict(status='pass',reference=PIN['editor_version'],states=len(expected),
                events=sum(len(row['events']) for row in expected),rejected=rejected)
    if visual:
        from p5_visual import visual as capture
        # The last input probes a dead tween before the scheduler removes it.
        # Advancing the window would deliberately change that lifetime.
        visual_steps=dest/'visual-steps.json'
        save(visual_steps,actions[:-1])
        report['images']=capture(project,dest,'tween',visual_steps,expected[:-1],128,80,max_delta=1)
    save(dest/'summary.json',report)
    print('PASS tween',report)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('dest',type=Path)
    parser.add_argument('--no-visual',action='store_true')
    args=parser.parse_args()
    run(args.dest.resolve(),not args.no_visual)
