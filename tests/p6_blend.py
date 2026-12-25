"""Godot authors an independent BlendTree fixture, records named behavior slices,
then exports the packed scene and its actual GDScript through the normal compiler."""
import copy
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
from source import stage,invoke,STOCK,Unsupported
from link import link
from emit import compile_js


def compare(work):
    project=work/'blend-probe'
    stage(HOME/'tests/p6_blend',project)
    (project/'stage.tscn').write_text('[gd_scene format=3]\n[node name="Stage" type="Node2D"]\n')
    invoke(STOCK,project,work/'user',['--editor','--import'])
    invoke(STOCK,project,work/'user',['--script','res://reference.gd','--quit-after','600'])
    raw,events,issues=source.extract(project)
    assert not issues,issues
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    assert {'timeline','timeline_events','animation_tree'}<={f['id'] for f in ir['features']}
    assert not files
    key=next(path for path,r in raw['catalog'].items() if r['kind']=='AnimationNodeBlendTree')
    assert len(raw['catalog'][key]['edges'])==8
    (work/'generated.mjs').write_text(compile_js(ir),encoding='utf8')
    subprocess.run(['node',HOME/'tests/p6_blend.mjs',work],cwd=HOME,check=True)
    checks={'disabled':'MODULE_DISABLED','unbound':'BLEND_PLAYER','unknown_type':'BLEND_TYPE',
            'missing_clip':'BLEND_CLIP','unknown_param':'BLEND_PARAMETER','read_only':'BLEND_PARAMETER',
            'dup':'BLEND_EDGE','missing':'BLEND_INPUT','cycle':'BLEND_CYCLE','private':'BLEND_NODE',
            'duration':'BLEND_FADE','invalid':'BLEND_PARAMETER','source':'BLEND_ROOT'}
    for name,expected in checks.items():
        broken=copy.deepcopy(raw)
        graph=broken['catalog'][key]
        rows={r['name']:r for r in graph['nodes']}
        scene=broken['scenes']['res://stage.tscn']
        tree=next(node for node in scene['nodes'] if node['type']=='AnimationTree')
        params=dict(tree['props'])['gdmini_parameters']['v']
        if name=='unbound':tree['props'].append(['anim_player','../Card'])
        if name=='unknown_type':rows['Layer']['kind']='Unknown'
        if name=='missing_clip':rows['Flash']['clip']='missing'
        if name=='unknown_param':params['parameters/Absent/scale']=0
        if name=='read_only':params['parameters/Shot/active']=0
        if name=='invalid':params['parameters/Shot/request']=5
        if name=='dup':graph['edges'].append(['Mix',0,'Walk'])
        if name=='missing':graph['edges'].pop()
        if name=='cycle':
            graph['nodes'].append({'kind':'TimeScale','name':'Disconnected'})
            graph['edges'].append(['Disconnected',0,'Disconnected'])
        if name=='private':rows['Flash']['name']='__proto__'
        if name=='duration':rows['Shot']['fadeIn']=-1.0
        if name=='source':tree['props'].append(['tree_root',None])
        try:errors=link(project,broken,events,('animation_tree',) if name=='disabled' else ())[2]
        except Unsupported as ex:errors=[ex.issue]
        assert any(e['code']==expected for e in errors),(name,expected,errors)
    print(len(checks),'negative BlendTree contracts passed.')


if __name__=='__main__':
    base=Path(os.environ.get('GDMINI_MOTION_WORK',HOME/'.work/p6-a')).resolve()
    base.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='blend-',dir=base) as temp:
        source.CACHE=Path(temp)
        compare(Path(temp))
