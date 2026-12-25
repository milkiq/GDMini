"""Export actual AnimationPlayer data. Compare behavior by operation rather than wall time."""
import argparse,json
from copy import deepcopy
from p5_shared import TESTS, Path, compile_case, oracle, replay, compare, read, save, link,build_payload
from source import Unsupported,PIN

project=TESTS/'fixtures/timeline'
steps=TESTS/'timeline_steps.json'


def check_rejections(data,trace):
    result={}
    for name,code in [('unavailable','MODULE_DISABLED'),('ordering','ANIMATION_KEYS'),
                      ('mode','ANIMATION_MODE'),('wrong-type','ANIMATION_TYPE'),('missing','ANIMATION_TARGET'),
                      ('component','ANIMATION_COMPONENT'),('private','SYMBOL'),('cycle','RESOURCE_CYCLE'),
                      ('mismatched','ANIMATION_LIBRARY'),('missing-name','ANIMATION_NAME')]:
        raw=deepcopy(data)
        player=raw['scenes']['res://panel.tscn']['nodes'][-1]
        clip=raw['catalog']['res://panel.tscn::move']
        book=raw['catalog']['res://panel.tscn::book']
        position=clip['tracks'][0]
        if name=='ordering':position['times'][1]=0
        if name=='mode':position['interpolation']=3
        if name=='wrong-type':position['kinds'][0]='Color'
        if name=='missing':position['path']='Other:position'
        if name=='component':position['path']='Card:position:z'
        if name=='private':position['path']='Card:__proto__'
        if name=='cycle':book['dependencies'].append('res://panel.tscn::book')
        if name=='mismatched':book['dependencies'].pop()
        if name=='missing-name':player['props'].append(['autoplay','no-match'])
        try:errors=link(project,raw,trace,('timeline',) if name=='unavailable' else ())[2]
        except Unsupported as ex:errors=[ex.issue]
        assert any(e['code']==code for e in errors),(name,code,errors)
        result[name]=code
    return result


def run(dest,visual):
    module,ir,raw,events=compile_case(project,dest)
    assert all(f['startup'] for f in ir['graph'].values())
    assert {'timeline','tint'}<={f['id'] for f in ir['features']}
    args=[json.dumps(read(steps))]
    expected=oracle(project,(TESTS/'timeline_oracle.gd').read_text('utf8'),args)
    actual=replay(module,(TESTS/'timeline_replay.mjs').read_text('utf8'),args)
    save(dest/'stock.json',expected)
    save(dest/'js.json',actual)
    compare(actual,expected)
    assert [x['label'] for x in expected]==['ready',*[s[0] for s in read(steps)]]
    labels=[event[0] for row in expected for event in row['events']]
    assert {'assigned','started','finished','changed'}<=set(labels)
    rejected=check_rejections(raw,events)
    report=dict(reference=PIN['editor_version'],status='pass',states=len(actual),events=len(labels),rejected=rejected)
    native=dest/'douyin';native.mkdir()
    build_payload(native,'douyin',ir,{},'webgl2')
    included=read(native/'report/modules.json')
    assert 'dist/animation-player.js' in included and 'dist/webgl.js' in included
    assert not {'dist/physics-space.js','dist/audio.js','dist/tiles.js','dist/raster.js'}&set(included)
    if visual:
        from p5_visual import visual as capture
        report['images']=capture(project,dest,'timeline',steps,expected,144,96,max_delta=1)
    save(dest/'summary.json',report)
    print('PASS timeline', report)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('dest',type=Path)
    parser.add_argument('--no-visual',action='store_true')
    args=parser.parse_args()
    run(args.dest.resolve(),not args.no_visual)
