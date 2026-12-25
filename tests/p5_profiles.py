"""Check optional modules in linked data and actual JS. No hand-written JS for any fixture."""
import json
from p5_shared import HOME, TESTS, Path, sys, extract, link, read, save, build_payload
from cli import tree_hash
from source import Unsupported, sha

PROJECTS={name:TESTS/'fixtures'/name for name in (
    'values','loops','sprites','tiles','filter','timeline','tween','ui','physics',
    'audio','pathfinding','particles')}
PROJECTS.update(materials=TESTS/'material_fixture',route=HOME/'examples/route-lab',
                flight=TESTS/'flight',meter=TESTS/'meter',
                pong=HOME/'compat/fixtures/godot-demo-projects/2d/pong')

# Check concrete bundler inputs as well as the logical dependency graph.
OPTIONAL={'animated':'animated-sprite','atlas':'atlas','audio':'audio',
          'materials':'material','particles':'particles','physics':'physics-space',
          'pathfinding':'astar-grid','tiles':'tiles','tween':'tween',
          'timeline':'animation-player','ui_button':'ui-button','ui_label':'label'}

def packages(work,ir,files):
    rows={}
    for target in ('douyin','browser'):
        for renderer in ('webgl2','canvas2d'):
            key=target+'-'+renderer
            folder=work/key
            folder.mkdir(parents=True)
            members=build_payload(folder,target,ir,files,renderer)
            modules=read(folder/'report/modules.json')
            bundle=(folder/'payload/game.js').read_bytes()
            for fn,used in [('dist/webgl.js',renderer=='webgl2'),('dist/raster.js',renderer=='canvas2d'),
                            ('hosts/browser.mjs',target=='browser'),('hosts/douyin.mjs',target=='douyin')]:
                assert (fn in modules)==used,(key,fn,modules)
            if target=='douyin':
                assert b'data:image/png' not in bundle and all(k in members for k in files)
            assert b'WebAssembly' not in bundle and not any(k.endswith(('.wasm','.pck')) for k in members)
            assert b'Permission is hereby granted' in bundle
            active={e['id'] for e in ir['features']}
            for feature,module in OPTIONAL.items():
                assert ('dist/'+module+'.js' in modules)==(feature in active),(key,feature,module)
            rows[key]=dict(bytes=sum(f['bytes'] for f in members.values()),js=len(bundle),
                archive=(folder/'export.zip').stat().st_size,sha256=sha((folder/'export.zip').read_bytes()),
                modules=sorted(modules),assets=len(files))
    return rows


def run(out):
    out.mkdir(parents=True,exist_ok=False)
    sdk=tree_hash()[0]
    descriptors={p.stem:read(p) for p in sorted((HOME/'features/p5').glob('*.json'))}
    required=read(HOME/'compat/p5_requirements.json')
    assert descriptors.keys()==required.keys(),'new manifest needs evidence groups'
    optional={k for k in descriptors if not (HOME/'features'/(k+'.json')).exists()}
    rejected=set()
    results={}
    for key,src in PROJECTS.items():
        project=src.resolve()
        raw,events,issues=extract(project)
        assert not issues,(key,issues)
        before=json.dumps([raw,events],sort_keys=True)
        ir,files,issues=link(project,raw,events)
        assert not issues,(key,issues)
        features=[d['id'] for d in ir['features']]
        assert len(features)==len(set(features)) and all(
            features.index(dep)<i for i,d in enumerate(ir['features']) for dep in d['requires'])
        assert not {'physics','space.empty'}<=set(features)
        if 'physics' in features:
            other,_,problems=link(project,raw,events,['space.empty'])
            assert not problems and other==ir,'disabled unused provider must have no effect'
        if key=='meter':
            assert features==['core']
        if key=='pong':
            assert not optional.intersection(features),features
        checks=sorted((set(features)&optional)|({'space.empty'} if key=='flight' else set()))
        for feature in checks:
            try: errors=link(project,raw,events,[feature])[2]
            except Unsupported as exc: errors=[exc.issue]
            assert any(e['code']=='MODULE_DISABLED' and e['feature']==feature for e in errors),(key,feature,errors[:2])
            rejected.add(feature)
        assert json.dumps([raw,events],sort_keys=True)==before,'linker mutated source: '+key
        row=dict(features=features,disabled=checks,bindings=sorted(
            f"{d['owner']}.{d['name']}" for d in ir['bindings'].values()))
        if key in ('route','pong'):
            row['packages']=packages(out/key,ir,files)
        # Resolve with *every* unused capability disabled, including the case
        # where all optional P5 implementations are explicitly unavailable.
        off=sorted(optional-set(features))
        slim,assets,issues=link(project,raw,events,off)
        assert not issues and slim==ir and assets==files,(key,'unused feature changed output',issues)
        row['disabled_unused']=off
        if key in ('route','pong'):
            pruned=out/key/'explicit-disabled'
            pruned.mkdir()
            build_payload(pruned,'douyin',slim,assets,'webgl2')
            assert sha((pruned/'export.zip').read_bytes())==row['packages']['douyin-webgl2']['sha256']
        assert json.dumps([raw,events],sort_keys=True)==before,'rebuild mutated source: '+key
        print('PASS',key,len(features),'features',len(checks),'exclusions',flush=True)
        results[key]=row
    assert optional<=rejected,('untested feature exclusions',sorted(optional-rejected))
    assert tree_hash()[0]==sdk,'mixed SDK'
    save(out/'summary.json',dict(status='passed',sdk=sdk,projects=results,
        optional=sorted(optional),exclusions=sum(len(r['disabled']) for r in results.values())))


if __name__=='__main__':
    run(Path(sys.argv[1]).resolve())
