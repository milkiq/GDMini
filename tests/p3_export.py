"""P3 end-to-end export and host contracts, including fail-closed tests."""
from pathlib import Path
import copy, json, subprocess, sys, tempfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME, save, read, extract, Unsupported
from cli import tree_hash
from link import link
from editor import verify_editor
from package_contract import contract,check,CASES
from p3_surface import check_images


def run(tmp,out):
    pin=tree_hash()[0]
    report={'sdk':pin,'builds':{},'blocked':{},'mutations':{}}
    build,staged=contract(tmp,report)
    variants={
        'aim':{'camera','layer','polygon'},
        'panels':{'control','color_rect'},
        'anchors':{'control','color_rect'},
        'layout':{'control','color_rect','polygon'},
        'routes':{'control','color_rect','layer'},
        'sampling':{'sprite'},
        'cameras':{'camera','polygon'},
        'stack':{'polygon','layer'},
        'follow':{'polygon','camera'}
    }
    optional=set().union(*variants.values())|{'timer','character','project','resources','actions','empty_space'}
    for case,needed in variants.items():
        src=CASES/case/'project'
        primary=build(case,src)
        # GUI routing lives in control.js and is selected by authored filters,
        # GUI callbacks or connections. It is not a separate JS entry point.
        gui={'gui_router'} if case in ('panels','anchors','layout','routes') else set()
        check(set(primary['features'])==needed|gui|{'core','canvas','touch'},(case,primary['features']))
        modules=set(primary['modules'])
        check({'dist/affine.js','dist/viewport.js','dist/renderer.js'}<=modules and
              'dist/raster.js' not in modules and not any(p.startswith('hosts/') for p in modules),modules)
        for key in optional:
            picked='dist/'+key.replace('_','-')+'.js' in modules
            check(picked==(key in needed),(case,key,picked))
        if case not in ('aim','panels','sampling','layout'):continue
        if case in ('aim','panels'):
            check(primary==build(case+'-repeat',staged(case,case+'-copy')),case+' not reproducible')
        for target in ('browser','douyin'):
            sibling=build(case+'-'+target,src,target)
            check(all(primary[k]==sibling[k] for k in ('ir','generated','bindings','features')),(case,target,'host drift'))
            hosts={m for m in sibling['modules'] if m.startswith('hosts/')}
            expected={'hosts/canvas.mjs','hosts/'+target+'.mjs'}
            if target=='douyin':expected.add('hosts/mini.mjs')
            check(hosts==expected,(case,target,hosts))
            check('dist/raster.js' in sibling['modules'],(case,target,'missing canvas renderer'))
    verify_editor(CASES/'aim/project',tmp/'aim-douyin/export.zip',tmp/'plugin.json')
    report['editor']=read(tmp/'plugin.json')
    node=subprocess.run(['node',HOME/'tests/p3_packages.mjs',tmp],cwd=HOME,timeout=75,capture_output=True)
    check(node.returncode==0,(node.stdout+node.stderr).decode('utf8','replace')[-1600:])
    report['runtime']=json.loads(node.stdout)
    print('RUNTIME',report['runtime'],flush=True)
    observations=out.with_name(out.stem+'-resize')
    subprocess.run(['node',HOME/'compat/resize.cjs',tmp/'aim-browser/payload',observations],
                   cwd=HOME,timeout=80,check=True)
    report['resize']=check_images(observations)
    negatives(build,staged,report)
    check(tree_hash()[0]==pin,'SDK drift')
    report['status']='passed'
    save(out,report)
    print('PASS',len(report['builds']),'builds',len(report['blocked']),'blocked',len(report['mutations']),'link mutations',flush=True)


def negatives(build,staged,report):
    for case,feature in [('aim','camera'),('aim','layer'),('panels','control'),('sampling','sprite'),('routes','touch')]:
        build('no-'+feature,CASES/case/'project',expected='MODULE_DISABLED',disabled=(feature,))

    def replace(file,needle,sub):
        old=file.read_text('utf8')
        check(needle in old,needle)
        file.write_text(old.replace(needle,sub,1),'utf8',newline='\n')
    for name,project,file,before,after,code in [
        ('expand','aim','project.godot','aspect="keep"','aspect="expand"','VIEWPORT_ASPECT'),
        ('snap','aim','project.godot','[rendering]','[rendering]\n2d/snap/snap_2d_vertices_to_pixel=true','PIXEL_SNAP'),
        ('integer','aim','project.godot','[display]','[display]\nwindow/stretch/scale_mode="integer"','STRETCH_MODE'),
        ('drag-margin','aim','main.tscn','zoom =','drag_horizontal_enabled = true\nzoom =','MISSING_PROPERTY'),
        ('zero','aim','main.tscn','zoom = Vector2(2,2)','zoom = Vector2(0,2)','FRONTEND'),
        ('mip','sampling','main.tscn','texture_filter = 1','texture_filter = 3','CANVAS_MODE'),
        ('filter','sampling','project.godot','default_texture_filter=0','default_texture_filter=3','TEXTURE_FILTER')
    ]:
        folder=staged(project,name)
        replace(folder/file,before,after)
        build(name,folder,expected=code)

    check(any('Zoom level' in i['detail'] for i in report['blocked']['zero']),'unrelated front-end error')
    # The stock player stops invalid serialized zoom before lowering. Also
    # exercise the linker's defense against an inconsistent extracted scene.
    camera_src=CASES/'aim/project'
    data,trace,issues=extract(camera_src)
    check(not issues,issues)
    camera=next(n for n in data['scenes']['res://main.tscn']['nodes'] if n['type']=='Camera2D')
    dict(camera['props'])['zoom']['v'][0]=0
    _,_,issues=link(camera_src,data,trace)
    check(any(i['code']=='CAMERA_ZOOM' for i in issues),issues)
    report['mutations']['zero-zoom']=next(i for i in issues if i['code']=='CAMERA_ZOOM')
    src=CASES/'panels/project'
    raw,rows,issues=extract(src)
    check(not issues,issues)
    def bad(name,code,mutate):
        data,trace=copy.deepcopy((raw,rows))
        props=data['scenes']['res://main.tscn']['nodes'][0]['props']
        call=next(e for row in trace for e in row['events'] if e['op']=='write_call_builtin_type')
        mutate(props,call,data['project'])
        try:_,_,errors=link(src,data,trace)
        except Unsupported as e:errors=[e.issue]
        check(any(i['code']==code for i in errors),(name,code,errors))
        report['mutations'][name]=next(i for i in errors if i['code']==code)
    bad('empty-viewport','VIEWPORT_SIZE',lambda p,c,d:d.update(height=0))
    bad('bad-filter','CANVAS_MODE',lambda p,c,d:p.append(['mouse_filter',3]))
    bad('invalid-z','Z_INDEX',lambda p,c,d:p.append(['z_index',4097]))
    bad('preset','ANCHOR_PRESET',lambda p,c,d:p.append(['anchors_preset',16]))
    bad('layout','CANVAS_MODE',lambda p,c,d:p.append(['layout_mode',4]))
    bad('other-builtin','BUILTIN_METHOD',lambda p,c,d:c.update(method='intersects'))
    bad('builtin-arity','BUILTIN_ARGS',lambda p,c,d:c.update(arguments=[]))
    bad('builtin-type','BUILTIN_ARGS',lambda p,c,d:c.update(arguments=[{'m':'self','t':'Control','i':0}]))


if __name__=='__main__':
    if not __debug__:raise SystemExit('Assertions required')
    scratch=HOME/'.work'
    scratch.mkdir(exist_ok=True)
    destination=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else scratch/'p3-export.json'
    with tempfile.TemporaryDirectory(dir=scratch,prefix='display-') as wd:run(Path(wd),destination)
