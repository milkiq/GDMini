"""Exercise the workbench and stock editor export extension in an isolated project."""
from pathlib import Path
import tempfile,sys,zipfile,subprocess,shutil,os
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME,STOCK,CACHE,stage,save,read,invoke,sha,toolcheck,PIN


def run(out):
    toolcheck()
    out=Path(out).resolve()
    out.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory(prefix='stock-editor-',dir=CACHE) as tmp:
        folder=Path(tmp)
        user=folder/'user'
        project=folder/'src'
        src=HOME/'examples/island-hop'
        stage(src,project)
        with (project/'project.godot').open('a',encoding='utf8') as f:
            f.write('\n[editor_plugins]\nenabled=PackedStringArray("res://addons/gdmini/plugin.cfg")\n')
        shutil.copytree(HOME/'addons/gdmini',project/'addons/gdmini')
        template=(HOME/'templates/export_presets.cfg').read_text('utf8')
        presets=[template]
        for i,host in enumerate(('module','browser'),1):
            presets.append(template.replace('preset.0',f'preset.{i}').replace('Douyin',host.title())
                           .replace('host="douyin"',f'host="{host}"').replace('"canvas2d"','"webgl2"'))
        (project/'export_presets.cfg').write_text('\n'.join(presets),'utf8')
        env=dict(os.environ,APPDATA=str(user),LOCALAPPDATA=str(user),GDMINI_SDK=str(HOME),PYTHONUTF8='1',
                 TMP=str(folder),TEMP=str(folder),GDMINI_TEMP=str(folder))
        invoke(STOCK,project,user,['--editor','--import'],env)
        def call(name,args,token):
            proc=subprocess.run([STOCK,'--headless','--verbose','--log-file',out/(name+'.log'),'--path',project,*args],
                cwd=project,capture_output=True,env=env,timeout=260,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            log=(proc.stdout+proc.stderr).decode('utf8','replace')
            (out/(name+'-stdout.log')).write_text(log,'utf8')
            errors=[s for s in log.splitlines() if 'ERROR:' in s and
                not (s.strip()=='ERROR: Failed to read the root certificate store.' and 'Loaded builtin CA certificates' in log)]
            assert not errors and proc.returncode==0 and token in log,([s[:260] for s in errors[:4]],proc.returncode,log[-500:])
        call('panel',['--script',HOME/'tests/p6_package_panel.gd','--quit-after','25000','--max-fps','120'],'WORKBENCH_TEST_OK')
        assert not list(folder.glob('gdmini-*.json')), 'workbench left a temporary config'
        config=read(project/'gdmini.json')
        assert config['renderer']=='webgl2' and config['target']=='douyin'
        policy=config['packages']
        assert policy==read(src/'islands.json'),policy
        save(out/'policy.json',policy)
        # First exercise the implicit project policy in the official editor.
        zip_path=out/'stock.zip'
        call('stock',['--export-release','GDMini Douyin',zip_path],'GDMINI_EXPORT_OK douyin')
        with zipfile.ZipFile(zip_path) as z:
            assert not z.testzip() and 'packs/reef/game.js' in z.namelist()
        # Use the same host metadata, but supply the policy independently via --packages.
        save(folder/'host.json',{'platforms':config['platforms']})
        subprocess.run([sys.executable,'-X','utf8',HOME/'build/cli.py',src,'--target','douyin',
                        '--config',folder/'host.json','--packages',src/'islands.json','--zip',out/'cli.zip'],cwd=HOME,
                        stdout=subprocess.PIPE,env=env,timeout=250,check=True)
        digest=sha(zip_path.read_bytes())
        assert digest==sha((out/'cli.zip').read_bytes()),'editor and CLI archives differ'
        info={'official':PIN['editor_version'],'zip':digest,'policy':policy,'checks':[
            'negative limit','prefetch conflict','round trip','budget breakdown','external edit guard','equal CLI ZIP']}
        for host in ('module','browser'):
            archive=out/(host+'.zip')
            call(host,['--export-release','GDMini '+host.title(),archive],'GDMINI_EXPORT_OK '+host)
            with zipfile.ZipFile(archive) as z:
                assert not z.testzip()
                if host=='module':
                    assert 'game.mjs' in z.namelist() and 'game.js' not in z.namelist()
                else:
                    html=z.read('index.html').decode('utf8')
                    assert r'<title>Lab\New &amp; &lt;A&gt; \temp</title>' in html and 'body{background:#abcdef78}' in html
        assert read(project/'gdmini.json')==config
        save(out/'workbench.json',{'config':config,'checks':['invalid config','zero budgets','hidden fields',
            'read-only review','module build','module preset','literal browser title and CSS colors']})
        save(out/'editor.json',info)
        print(info)


if __name__=='__main__':run(sys.argv[1])
