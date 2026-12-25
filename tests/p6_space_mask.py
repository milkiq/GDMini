"""Check CanvasItem alpha groups, feature stripping, and desktop compositing."""
import argparse
from copy import deepcopy
from pathlib import Path
import tempfile

from p6_space_line import (BACKENDS, TESTS, PIN, Unsupported, build_payload, diff, link,
                           native, node, read, require, save, sha, source)

PROJECT = TESTS/'p6_space_mask'


def export(folder):
    old = source.CACHE
    try:
        source.CACHE = folder
        raw,events,issues = source.extract(PROJECT)
    finally:
        source.CACHE = old
    require(not issues,issues)
    ir,files,issues = link(PROJECT,raw,events)
    require(not issues,issues)
    features = [f['id'] for f in ir['features']]
    require({'masks','ui_texture','touch'}<=set(features),features)
    try:
        _,_,issues = link(PROJECT,raw,events,('masks',))
    except Unsupported as ex:
        issues = [ex.issue]
    require(any(i['code']=='MODULE_DISABLED' for i in issues),issues)
    for path,prop,value,expected in [
        ('./Both','clip_children',3,'MASK_MODE'),
        ('./Both/Paint','clip_children',1,'MASK_NESTED'),
        ('./Flat','y_sort_enabled',True,'MASK_SORT'),
        ('./Both','use_parent_material',True,'MASK_MATERIAL')
    ]:
        example = deepcopy(raw)
        nodes = example['scenes']['res://masks.tscn']['nodes']
        target = next(n for n in nodes if n['path']==path)
        target['props'] = [p for p in target['props'] if p[0]!=prop]+[[prop,value]]
        _,_,issues = link(PROJECT,example,events)
        require(any(i['code']==expected for i in issues),expected,issues)
    hashes = {}
    for name,target,renderer in [('module','module','canvas2d'),('douyin','douyin','webgl2'),
                                 ('webgl2','browser','webgl2'),('canvas2d','browser','canvas2d')]:
        out = folder/name
        out.mkdir()
        build_payload(out,target,ir,files,renderer)
        hashes[name] = sha((out/'report/generated.mjs').read_bytes())
        mods = read(out/'report/modules.json')
        require(('dist/mask-target.js' in mods)==(renderer=='webgl2'),name,mods)
    require(len(set(hashes.values()))==1,hashes)
    # Keep identical nodes, texture and Z order. Strip only the property and
    # the script which manipulates it to test a true no-mask production build.
    plain = deepcopy(raw)
    plain['scripts'] = {}
    for n in plain['scenes']['res://masks.tscn']['nodes']:
        n.pop('script',None)
        n['props'] = [p for p in n['props'] if p[0]!='clip_children']
    ir,files,issues = link(PROJECT,plain,[])
    require(not issues,issues)
    require('masks' not in {f['id'] for f in ir['features']},ir['features'])
    for renderer in BACKENDS:
        out=folder/('plain-'+renderer)
        out.mkdir()
        build_payload(out,'browser',ir,files,renderer)
        mods = read(out/'report/modules.json')
        require('dist/mask-target.js' not in mods,renderer,mods)
        code = (out/'payload/game.js').read_bytes()
        for token in (b'maskImage',b'clip_children',b'clip_children_mode',b'destination-in'):
            require(token not in code,renderer,token)
    return {'features':features,'generated':hashes,'negativeCases':5,'noMaskBuilds':list(BACKENDS)}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    parser.add_argument('--visual',action='store_true')
    args=parser.parse_args()
    out=args.output.resolve()
    require(not out.is_relative_to(PROJECT))
    out.mkdir(parents=True)
    report={'godot':PIN['editor_version'],'export':export(out)}
    with tempfile.TemporaryDirectory(dir=out,prefix='mask-') as t:
        native(Path(t),out,args.visual,PROJECT,'p6_space_mask_oracle.gd','masks.json')
    replay=node('p6_space_mask_replay.mjs',out/'module/payload/game.mjs')
    save(out/'js.json',replay['rows'])
    reference=read(out/'native.json')
    require(reference==replay['rows'] and len(reference)==5,reference,replay['rows'])
    report.update(events=5,groups=replay['groups'])
    if args.visual:
        report.update(node('p6_space_line_browser.cjs',out))
        for name in BACKENDS:
            report[name]=[diff(out/'native'/f'event-{i}.png',out/name/f'event-{i}.png') for i in range(5)]
            print(name,[(d['above2'],d['max'],round(d['mean'],4)) for d in report[name]])
        save(out/'summary.json',report)
        for name in BACKENDS:
            for i,row in enumerate(report[name]):
                require(row['above2']==0 and row['max']<=2,name,i,row)
    report.update(status='passed')
    save(out/'summary.json',report)
    print('PASS',report['events'],'alpha-mask behavior slices, mask-free module stripping')


if __name__=='__main__':
    main()
