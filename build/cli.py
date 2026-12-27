"""One command used by the stock editor and the standalone operator."""
from source import (read,save,HERE,HOME,CACHE,Path,extract,sha,check,Unsupported,
                    configure_tools,set_temp_root,temp_dir,tempfile,subprocess,shutil,json,os)
from link import link
from publish import destinations,publish
from emit import compile_js
from distribution import arrange,measure,enforce
from packages import export_rules,dependency_summary
from project_config import TARGETS,SETTINGS,browser_color,read_config,renderer_for
from diagnostics import explain
import argparse,re,zipfile,sys

def _clean_timeout(raw):
    if not isinstance(raw,dict):return None
    out={}
    for k in ('request','connectSocket','uploadFile','downloadFile'):
        v=raw.get(k)
        if isinstance(v,(int,float)) and not isinstance(v,bool) and int(v)>0:
            out[k]=int(v)
    return out or None

def host_config(target,output,ir,packages,platform_cfg=None):
    pcfg=platform_cfg if isinstance(platform_cfg,dict) else {}
    if target=='browser':
        html=(HOME/'hosts/index.html').read_text('utf8')
        bg=browser_color(pcfg.get('backgroundColor',''))
        if bg:
            html=html.replace('body{background:#101820}',f'body{{background:{bg}}}',1)
        title=str(pcfg.get('title') or '').strip()
        if title:
            safe_title=title.replace('&','&amp;').replace('<','&lt;').replace('>','&gt;')
            html=re.sub(r'<title>.*?</title>',lambda _:f'<title>{safe_title}</title>',html,count=1)
        (output/'index.html').write_text(html,'utf8',newline='\n')
    if target in ('browser','module'):return
    cfg=ir['project']
    orient=str(pcfg.get('deviceOrientation') or 'auto').strip()
    if orient not in ('portrait','landscape','landscapeLeft','landscapeRight'):
        orient='landscape' if cfg['width']>=cfg['height'] else 'portrait'
    game=dict(deviceOrientation=orient)
    if 'showStatusBar' in pcfg and isinstance(pcfg['showStatusBar'],bool):
        game['showStatusBar']=pcfg['showStatusBar']
    if target=='taptap' and isinstance(pcfg.get('iOSHighPerformance'),bool):
        game['iOSHighPerformance']=pcfg['iOSHighPerformance']
    nt=_clean_timeout(pcfg.get('networkTimeout'))
    if nt:game['networkTimeout']=nt
    if target=='wechat' and isinstance(pcfg.get('openDataContext'),str) and pcfg['openDataContext'].strip():
        game['openDataContext']=pcfg['openDataContext'].strip()
    nav=pcfg.get('navigateToMiniGameAppIdList')
    if isinstance(nav,list):
        ids=[str(x).strip() for x in nav if str(x).strip()]
        if ids:game['navigateToMiniGameAppIdList']=ids
    if packages and packages['subpackages']:
        game['subpackages']=packages['subpackages']
    save(output/'game.json',game)
    settings={'es6':True} if target=='taptap' else {'urlCheck':True}
    if isinstance(pcfg.get('setting'),dict):
        for k,v in pcfg['setting'].items():
            if k in SETTINGS and isinstance(v,bool):
                settings[k]=v
    proj=dict(compileType='game',setting=settings)
    appid=str(pcfg.get('appid') or '').strip()
    if appid:proj['appid']=appid
    pname=str(pcfg.get('projectname') or '').strip()
    if pname:proj['projectname']=pname
    if target=='wechat':
        libv=str(pcfg.get('libVersion') or '').strip()
        if libv:proj['libVersion']=libv
    if target=='taptap':
        cid=str(pcfg.get('client_id') or '').strip()
        if cid:proj['client_id']=cid
    save(output/'project.config.json',proj)
    if target in ('douyin','taptap'):
        # Rspuck 2.17.7 inherits sideEffects:false from a parent JS project
        # and drops path-loaded files unless we set a package-local scope.
        # TapTap's build checker also requires an explicit project root.
        save(output/'package.json',dict(private=True,sideEffects=True))

def tree_hash(roots=('engine','build','features','hosts','addons','dist','templates','skills')):
    result={}
    for name in roots:
        root=HOME/name
        if not root.exists():continue
        for p in sorted(root.rglob('*')):
            if p.is_file() and p.suffix not in ('.pyc','.o','.tmp','.log','.uid') and '__pycache__' not in p.parts:
                result[p.relative_to(HOME).as_posix()]=sha(p.read_bytes())
    for name in ('package.json','package-lock.json','tsconfig.json','Godot-MIT.txt'):
        fp=HOME/name
        if fp.is_file():result[name]=sha(fp.read_bytes())
    return sha(json.dumps(result,sort_keys=True).encode()),result

def check_renderer(target,ir,renderer):
    if renderer=='canvas2d' and target!='module' and any(f['id']=='lights' for f in ir['features']):
        raise Unsupported('LIGHT_RENDERER','project.godot','Light2D','choose --renderer webgl2')
    if renderer=='canvas2d' and target!='module' and any(f['id']=='shaders' for f in ir['features']):
        path=next((p for p,v in ir.get('catalog',{}).items() if v['kind']=='Shader'),'project.godot')
        raise Unsupported('SHADER_RENDERER',path,'ShaderMaterial','choose --renderer webgl2')

def build_payload(work,target,ir,files,renderer='canvas2d',rules=None,physics='planck',platform_cfg=None):
    check_renderer(target,ir,renderer)
    check(physics in ('planck','rapier'),'PHYSICS','--physics',str(physics),'choose planck or rapier')
    import base64
    report=work/'report';report.mkdir(exist_ok=True)
    # Only explicit media rules may change audio, before package sizing and hashing.
    ir,files,packages=arrange(ir,files,rules,target)
    output=work/'payload';output.mkdir()
    save(report/'linked.json',ir)
    (report/'generated.mjs').write_text(compile_js(ir),'utf8',newline='\n')
    # Small browser previews with per-pixel sprite tint must remain origin-clean
    # when opened from disk. Never duplicate a texture in JS and the output folder.
    inline=(not packages and target=='browser' and (renderer=='webgl2' or any(f['id']=='tint' for f in ir['features'])) and
            sum(map(len,files.values()))<=65536)
    urls={}
    for name,content in files.items():
        if inline and name.endswith(('.png','.jpg')):
            urls[name]='data:image/'+('png' if name.endswith('.png') else 'jpeg')+';base64,'+base64.b64encode(content).decode('ascii')
            continue
        q=output/name;q.parent.mkdir(exist_ok=True,parents=True);q.write_bytes(content)
    if urls:save(report/'image-urls.json',urls)
    return bundle_payload(work,target,ir,renderer,physics,packages,platform_cfg)

def bundle_payload(work,target,ir,renderer,physics,packages,platform_cfg):
    output=work/'payload'
    report=work/'report'
    host_config(target,output,ir,packages,platform_cfg)
    res=subprocess.run(['node',HERE/'pack.mjs',work,target,renderer,physics],cwd=HOME,capture_output=True,timeout=45)
    check(not res.returncode,'BUNDLE','build/pack.mjs',target,res.stderr.decode('utf8','replace')[:1200])
    members={p.relative_to(output).as_posix():{'bytes':p.stat().st_size,'sha256':sha(p.read_bytes())}
             for p in sorted(output.rglob('*')) if p.is_file()}
    if packages:
        measure(packages,output,members)
        save(report/'packages.json',packages)
        enforce(packages)
    with zipfile.ZipFile(work/'export.zip','w') as z:
        for p in sorted(output.rglob('*')):
            if not p.is_file():continue
            key=p.relative_to(output).as_posix()
            data=p.read_bytes()
            z.writestr(zipfile.ZipInfo(key,(2020,1,1,0,0,0)),data,zipfile.ZIP_DEFLATED,compresslevel=9)
    with zipfile.ZipFile(work/'export.zip') as z:
        check(not z.testzip() and set(z.namelist())==set(members),'ARCHIVE',target,'integrity')
    return members
def package_policy(packages, rules, target, renderer, single, strategy, prefetch):
    if not single and rules is None and packages is not None:
        from project_config import _unique_keys
        try:
            rules=json.loads(Path(packages).read_text('utf-8-sig'),object_pairs_hook=_unique_keys)
        except (ValueError,OSError,RecursionError) as error:
            raise Unsupported('PACKAGE_RULE','--packages','unreadable JSON',str(error)) from error
        check(isinstance(rules,dict),'PACKAGE_RULE','--packages','JSON object required')
    return export_rules(rules,target,spatial=renderer=='webgl3d',single=single,strategy=strategy,prefetch=prefetch)


def project_build(src,work,target,disabled=(),only_check=False,seed=None,touch_layout=None,renderer='canvas2d',packages=None,
                  trusted_plugins=False,resources=None,import_settings=None,physics='planck',platform_cfg=None,
                  rules_override=None,compact_3d=None,single_package=False,
                  package_strategy=None,package_prefetch=None,variant=None):
    src=src.resolve();work=work.resolve()
    check(not work.is_relative_to(src),'DESTINATION',str(work),'choose a directory outside the project')
    work.mkdir(parents=True,exist_ok=True)
    report=work/'report'
    check(not report.exists() and not (work/'payload').exists() and not (work/'export.zip').exists(),'DESTINATION',str(work),'choose a new output directory')
    info={'target':target,'status':'blocked','toolchain':tree_hash()[0],'disabled':list(disabled),'issues':[]}
    try:
        check(target in TARGETS,'TARGET',str(target),'unknown host')
        renderer=renderer_for(target,renderer)
        check(renderer in ('canvas2d','webgl2','webgl3d'),'RENDERER','--renderer',str(renderer),'choose canvas2d, webgl2 or webgl3d')
        if target=='browser' and isinstance(platform_cfg,dict):
            browser_color(platform_cfg.get('backgroundColor',''))
        check(physics in ('planck','rapier'),'PHYSICS','--physics',str(physics),'choose planck or rapier')
        info['renderer']='none' if target=='module' else renderer
        info['physics']=physics
        rules=package_policy(packages,rules_override,target,renderer,single_package,package_strategy,package_prefetch)
        scope={}
        default_import=src/'gdmini.import.json'
        if import_settings is None and default_import.is_file():import_settings=default_import
        if import_settings is not None:
            from import_settings import declaration
            check(trusted_plugins,'IMPORT_SETTINGS','--import-settings','requires --trusted-plugins')
            scope['import_settings']=declaration(import_settings)
            info['import_settings']=scope['import_settings']
            save(report/'import-settings.json',scope['import_settings'])
        if resources is not None:
            try:spec=read(Path(resources))
            except (ValueError,OSError,RecursionError) as error:
                raise Unsupported('RESOURCE_SCOPE','--resources','unreadable JSON',str(error)) from error
            check(isinstance(spec,dict),'RESOURCE_SCOPE','--resources','JSON object required')
            scope['resource_scope']=spec
        if variant is not None:
            check(renderer!='webgl3d','SPATIAL_OPTIONS','webgl3d','2D export variant')
            from export_variant import read_variant
            scope['variant'],info['variant']=read_variant(src,variant)
            save(report/'variant.json',info['variant'])
        if trusted_plugins:info['trusted_plugins']=True
        if renderer=='webgl3d':
            import spatial
            info.update(profile='spatial',physics='none')
            data=scope.pop('resource_scope',None)
            check(not disabled and physics=='planck' and touch_layout is None and
                  (data is None or (set(data)<={'version','dataFiles','resources','includeLinked'} and
                   data.get('dataFiles') and not data.get('resources') and not data.get('includeLinked'))),
                  'SPATIAL_OPTIONS','webgl3d','2D feature, physics, touch-layout and resource overrides are unavailable')
            if data is not None:
                from p6_script_resources import resource_scope
                data=resource_scope(data)
            raw,events,issues=spatial.extract(src,trusted_plugins=trusted_plugins,**scope)
            if raw and data is not None:raw['resourceScope']=data
        else:
            check(compact_3d is not True,'SPATIAL_OPTIONS','--compact-3d','choose --renderer webgl3d')
            raw,events,issues=extract(src,trusted_plugins=trusted_plugins,**scope)
        info['issues']=issues
        if raw:
            save(report/'scene.json',raw)
            if 'resourceScope' in raw:
                info['resource_scope']=raw['resourceScope']
                save(report/'resource-scope.json',raw['resourceScope'])
            if 'scriptProfile' in raw:
                save(report/'script-profile.json',raw['scriptProfile'])
                info['script_profile']={k:raw['scriptProfile'].get(k) for k in ('input','retained','open_reflection')}
            info.update(entry=raw['project']['entry'],scenes=len(raw['scenes']),scripts=len(raw['scripts']),functions=len(events),importNotes=raw.get('importNotes',[]))
        if not issues and renderer=='webgl3d':
            spatial.build(src,work,target,raw,events,seed,rules,compact_3d,platform_cfg,
                          only_check,info,bundle_payload)
        elif not issues:
            layout=None
            if touch_layout is not None:
                try:layout=read(Path(touch_layout))
                except (ValueError,OSError,RecursionError) as error:
                    raise Unsupported('TOUCH_LAYOUT','--touch-layout','unreadable JSON',str(error)) from error
                check(isinstance(layout,dict),'TOUCH_LAYOUT','--touch-layout','JSON object required')
            ir,files,issues=link(src,raw,events,disabled,layout,rules)
            save(report/'dependencies.json',ir['graph'])
            info['dependencies']=dependency_summary(ir['graph'])
            if seed is not None:
                check(type(seed) is int and abs(seed)<2**53,'SEED','--seed',str(seed))
                ir['project']['seed']=seed
                info['seed']=seed
            info['issues']=issues
            if ir.get('warnings'):info['warnings']=ir['warnings']
            info.update(features=[f['id'] for f in ir['features']],nodes=len(ir['scene']['nodes']),bindings=sorted(ir['bindings']))
            if not issues:
                check_renderer(target,ir,renderer)
                if 'packages' in info['features']:
                    # Preflight measures a real compilation. A failed budget
                    # never publishes an apparently runnable partial archive.
                    with tempfile.TemporaryDirectory(prefix='stage-',dir=work) as temp:
                        stage=Path(temp)
                        try:
                            members=build_payload(stage,target,ir,files,renderer,rules,physics,platform_cfg)
                        finally:
                            if (stage/'report').is_dir():shutil.copytree(stage/'report',report,dirs_exist_ok=True)
                        summary=read(report/'packages.json')
                        info['packages']={name:{k:g[k] for k in ('bytes','decoded_bytes','deflate_bytes')}
                                          for name,g in summary['packages'].items()}
                        info['logical_digest']=summary['logical_digest']
                        info['dependencies']=summary['dependencies']
                        info['modules']=read(report/'modules.json')
                        if not only_check:
                            info['files']=members
                            info['archive']=sha((stage/'export.zip').read_bytes())
                            (stage/'payload').replace(work/'payload')
                            (stage/'export.zip').replace(work/'export.zip')
                        info['status']='checked' if only_check else 'built'
                elif only_check:
                    save(report/'linked.json',ir);info['status']='checked'
                else:
                    info['files']=build_payload(work,target,ir,files,renderer,physics=physics,platform_cfg=platform_cfg)
                    info['archive']=sha((work/'export.zip').read_bytes())
                    info['modules']=read(report/'modules.json')
                    info['status']='built'
    except Unsupported as err:info['issues'].append(err.issue)
    info['issues']=[explain(i) for i in info['issues']]
    save(report/'result.json',info)
    return info
def _resolve_opt_path(project,raw):
    if not raw or not str(raw).strip():return None
    s=str(raw).strip()
    if s.startswith('res://'):return (project/s[6:]).resolve()
    p=Path(s)
    return p if p.is_absolute() else (project/p).resolve()

def main():
    p=argparse.ArgumentParser(description='Trusted projects only. Godot imports and compilation may execute project code.')
    p.add_argument('project',type=Path)
    p.add_argument('--config',type=Path,help='unified project gdmini.json config (shared by Editor workbench and CI)')
    p.add_argument('--godot-exe',type=Path,help='Godot 4.8 editor executable (auto-passed by Editor plugin)')
    p.add_argument('--recorder',type=Path,help='custom GDScript recorder directory or executable')
    p.add_argument('--target',choices=TARGETS,default=None)
    policy=p.add_mutually_exclusive_group()
    policy.add_argument('--packages',type=Path,help='scene or directory package rules (defaults to project gdmini.packages.json if present)')
    policy.add_argument('--single-package',action='store_true',help='ignore project package rules for this export')
    p.add_argument('--package-strategy',choices=('auto','startup'),
                   help='defer proven asynchronous resources or mount every package before startup')
    p.add_argument('--package-prefetch',choices=('manual','first_present'),
                   help='when to request inferred groups in auto mode')
    p.add_argument('--resources',type=Path,help='closed dynamic resource list, defaults to project gdmini.resources.json')
    p.add_argument('--variant',type=Path,help='checked, project-local 2D export variant JSON')
    p.add_argument('--import-settings',type=Path,help='temporary trusted plugin settings for editor import (default gdmini.import.json)')
    p.add_argument('--trusted-plugins',action='store_true',
                   help='enable the project editor plugins during stock import and link runtime @tool scripts (executes code)')
    p.add_argument('--renderer',choices=('canvas2d','webgl2','webgl3d'),default=None,help='canvas2d or webgl2 for 2D, webgl3d for spatial scenes on WebGL 2')
    p.add_argument('--compact-3d',action=argparse.BooleanOptionalAction,default=None,
                   help='platform-specific texture compression and font subsets (3D mini games default to on)')
    p.add_argument('--physics',choices=('planck','rapier'),default=None,help='compile a single 2D physics backend (planck pure JS or rapier Wasm)')
    p.add_argument('--check',action='store_true',help='compile, link and report missing capabilities without a distribution')
    p.add_argument('--touch-layout',type=Path,help='JSON v1 digital action regions or v2 physical key stick and mouse buttons')
    p.add_argument('--seed',type=int,help='reproducible global randf stream, randomized by default')
    p.add_argument('--without',action='append',default=[],metavar='FEATURE')
    p.add_argument('--zip-out',type=Path,help='optional .zip archive emitted alongside --deploy-dir')
    dest=p.add_mutually_exclusive_group(required=False)
    dest.add_argument('--scan-dependencies',action='store_true',help='report dynamic sites, candidates and optional draft JSON without writing')
    dest.add_argument('--apply-scan',type=Path,help='review a scan report with an edited draft, merge only on success')
    dest.add_argument('--install-skill',action='store_true',help='install gdmini-adapt into the project .agents/skills, never overwrite')
    dest.add_argument('--out',type=Path,help='new external build directory (contains payload/, report/, export.zip)')
    dest.add_argument('--deploy-dir',type=Path,help='deploy into a new, empty or previously managed GDMini directory')
    dest.add_argument('--zip',type=Path,help='editor export, replace selected archive only after success')
    dest.add_argument('--review',action='store_true',help='preflight an editor build and return the complete layout as JSON, no output files')
    a=p.parse_args()
    ucfg=read_config(a.config) if a.config is not None else {}
    configure_tools(str(a.godot_exe) if a.godot_exe else None,str(a.recorder) if a.recorder else None)
    proj=a.project.resolve()
    if a.install_skill:
        from discovery import install
        print(json.dumps(install(proj)))
        return 0
    target=a.target or ucfg.get('target') or 'browser'
    renderer=renderer_for(target,a.renderer or ucfg.get('renderer') or 'canvas2d')
    physics=a.physics or ucfg.get('physics') or 'planck'
    opts=ucfg.get('options',{})
    compact_3d=a.compact_3d
    if renderer=='webgl3d' and compact_3d is None:compact_3d=opts.get('compact_3d')
    trusted_plugins=a.trusted_plugins or opts.get('trusted_plugins',False)
    if a.single_package and (a.package_strategy or a.package_prefetch):
        p.error('--single-package conflicts with --package-strategy and --package-prefetch')
    single_package=a.single_package or (opts.get('single_package',False) and not a.package_strategy and not a.packages)
    if single_package and a.package_prefetch:
        p.error('--package-prefetch requires the auto package strategy')
    touch_layout=a.touch_layout or _resolve_opt_path(proj,opts.get('touch_layout'))
    raw_resources=opts.get('resources','').strip()
    resources=a.resources or (proj/raw_resources.removeprefix('res://') if raw_resources else None)
    import_settings=a.import_settings or _resolve_opt_path(proj,opts.get('import_settings'))
    variant=a.variant or _resolve_opt_path(proj,opts.get('variant'))
    platform_cfg=ucfg.get('platforms',{}).get(target)
    rules_override=None
    packages=a.packages
    if not single_package and packages is None:
        rules_override=ucfg.get('packages')
    declared=proj/'gdmini.resources.json'
    if resources is None and declared.is_file():resources=declared
    default_pkg=proj/'gdmini.packages.json'
    if packages is None and rules_override is None and not single_package and default_pkg.is_file():packages=default_pkg
    if a.scan_dependencies or a.apply_scan:
        check(not a.apply_scan or renderer!='webgl3d','SPATIAL_OPTIONS','--apply-scan',
              'the 3D dependency scan is read-only')
        import discovery
        if a.check or a.zip_out:p.error('scan and apply cannot be combined with --check or --zip-out')
        path=(resources or declared).absolute()
        if a.scan_dependencies:
            default_import=proj/'gdmini.import.json'
            imports=import_settings or (default_import if default_import.is_file() else None)
            rules=package_policy(packages,rules_override,target,renderer,single_package,a.package_strategy,a.package_prefetch)
            if renderer=='webgl3d':
                check(variant is None,'SPATIAL_OPTIONS','webgl3d','2D export variant')
                result=discovery.scan_spatial(proj,trusted_plugins,imports,rules)
            else:
                result=discovery.scan(proj,path,trusted_plugins,imports,rules=rules,variant=variant)
            result['issues']=[explain(i) for i in result['issues']]
            print(json.dumps(result))
            return 2 if result['issues'] else 0
        from project_config import _unique_keys
        request=json.loads(a.apply_scan.read_text('utf-8-sig'),object_pairs_hook=_unique_keys)
        proposed=discovery.verify_request(proj,path,request)
        a.review=True
    deploy_dir=a.deploy_dir
    zip_out=a.zip or a.zip_out
    default_zip=False
    if not a.out and not a.zip and not a.review and not deploy_dir:
        out_cfg=ucfg.get('output',{}) if isinstance(ucfg,dict) else {}
        if isinstance(out_cfg,dict) and str(out_cfg.get('dir') or '').strip():
            # Keep links visible until the publication path checks run.
            deploy_dir=proj/str(out_cfg['dir']).strip().removeprefix('res://')
            default_zip=out_cfg.get('zip') and zip_out is None
        else:
            p.error('one of --out, --deploy-dir, --zip, --review (or output.dir in --config) is required')
    if a.review:a.check=True
    if a.zip and a.check:p.error('use --out or --review for checks')
    if a.zip_out and not deploy_dir and not a.review:p.error('--zip-out requires a deployment directory')
    def run(work):
        scope=resources
        if a.apply_scan:
            scope=Path(work)/'proposed.json'
            save(scope,proposed)
        info=project_build(proj,work,target,a.without,a.check,a.seed,touch_layout,renderer,packages,
                           trusted_plugins,scope,import_settings,physics,platform_cfg,rules_override,compact_3d,single_package,
                           a.package_strategy,a.package_prefetch,variant)
        if a.apply_scan and info['status']=='checked':
            discovery.commit(proj,path,request)
            info['applied']=str(path)
        if a.review or deploy_dir:
            layout=Path(work)/'report/packages.json'
            if a.review:
                info={k:info[k] for k in ('status','target','renderer','physics','profile','spatial','dependencies','issues','warnings','resource_scope','script_profile','import_settings','variant','applied') if k in info}
            if layout.exists():info['layout']=read(layout)
        return info
    if a.out:
        out_dir,_=destinations(proj,a.out,None)
        check(not out_dir.exists() or not any(out_dir.iterdir()),'DESTINATION',str(out_dir),'choose a new output directory')
        out_dir.parent.mkdir(parents=True,exist_ok=True)
        set_temp_root(out_dir.parent)
        info=run(out_dir)
        print(json.dumps(info,ensure_ascii=True))
        return 0 if info['status']!='blocked' else 2
    if not a.check:
        deploy_dir,zip_out=destinations(proj,deploy_dir,zip_out,default_zip)
        set_temp_root((deploy_dir or zip_out).parent)
    with temp_dir(prefix='gdmini-review-' if a.check else 'gdmini-deploy-',project=proj) as d:
        work=Path(d)
        info=run(work)
        if not a.check and info['status']=='built':
            publish(proj,work,info,deploy_dir,zip_out,default_zip)
            if deploy_dir:
                info['deploy_dir']=str(deploy_dir)
                if zip_out:info['zip_out']=str(zip_out)
        print(json.dumps(info,ensure_ascii=True))
        return 0 if info['status']!='blocked' else 2
if __name__=='__main__':
    try:sys.exit(main())
    except Unsupported as e:
        print(json.dumps(explain(e.issue),ensure_ascii=True),file=sys.stderr);sys.exit(2)
    except (OSError,ValueError,RecursionError,subprocess.TimeoutExpired) as e:
        print(json.dumps(dict(code='CLI_INPUT',where='cli.py',detail=str(e))),file=sys.stderr);sys.exit(2)
