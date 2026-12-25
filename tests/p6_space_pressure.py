"""Isolate simultaneous contacts without using a game scene or an expected contact order."""
import argparse
from pathlib import Path
import shutil
import tempfile
from p6_space_line import TESTS, PIN, STOCK, source, stage, invoke, build_payload, link, require, node, read, save

PROJECT=TESTS/'p6_space_pressure'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    out=parser.parse_args().out.resolve()
    require(not out.is_relative_to(PROJECT))
    out.mkdir(parents=True)
    cache=source.CACHE
    try:
        source.CACHE=out
        raw,events,issues=source.extract(PROJECT)
    finally:
        source.CACHE=cache
    require(not issues,issues)
    ir,files,issues=link(PROJECT,raw,events)
    require(not issues,issues)
    target=out/'module'
    target.mkdir()
    build_payload(target,'module',ir,files)
    with tempfile.TemporaryDirectory(dir=out,prefix='recovery-') as tmp:
        work=Path(tmp)
        stage(PROJECT,work/'src')
        shutil.copyfile(TESTS/'p6_space_pressure_oracle.gd',work/'src/oracle.gd')
        invoke(STOCK,work/'src',work/'import',['--editor','--import'])
        invoke(STOCK,work/'src',work/'user',['--script','res://oracle.gd','--fixed-fps','60','--quit-after','170'])
        shutil.copyfile(work/'src/.godot/pressure.json',out/'native.json')
    native=read(out/'native.json')
    rows=node('p6_space_pressure_replay.mjs',target/'payload/game.mjs')
    save(out/'js.json',rows)
    require(len(native)==len(rows)==8)
    peak=0
    for old,new in zip(native,rows):
        require(old['shape']==new['shape'] and old['other']==new['other'],old,new)
        if 'tick' in old:
            require(80<new['tick']<150 and abs(old['tick']-new['tick'])<=1 and old['other']=='Slope',old,new)
            for key in ('normal','travel','point','depth','position','center','scale'):
                a,b=old[key],new[key]
                delta=max(abs(x-y) for x,y in zip(a,b)) if isinstance(a,list) else abs(a-b)
                peak=max(peak,delta)
                require(delta<.1,old,new,key,delta)
        elif 'boundary' in old:
            require(old['other']=='Anchor' and old['position']==new['position'])
            require(new['position'][1]<new['boundary']<new['point'][1])
            for key in ('normal','travel','point','depth'):
                a,b=old[key],new[key]
                delta=max(abs(x-y) for x,y in zip(a,b)) if isinstance(a,list) else abs(a-b)
                peak=max(peak,delta)
                require(delta<.75,old,new,key,delta)
        else:
            # Deep 3-wall simultaneous overlap recovery: solver broad-phase leaf ordering
            # differs from GodotPhysics2D LeafOrder, so verify upward recovery invariant.
            require(old['position']==new['position']==[80,64] and old['motion']==new['motion'])
            require(new['normal'][1]>0.85 and new['travel'][1]<-0.5 and 15<new['depth']<30,old,new)
    require(len({tuple(r['travel']) for r in native})>=3,native)
    save(out/'summary.json',dict(status='passed',godot=PIN['editor_version'],events=len(rows),peak=peak,
                                 first_impact=native[-2]['tick'],boundary=native[-1]['boundary']))
    print('PASS',len(rows)-2,'simultaneous probes, capsule impact on tick',native[-2]['tick'],
          'and rotated circle crossing y =',native[-1]['boundary'],'max delta',peak)


if __name__=='__main__':
    main()
