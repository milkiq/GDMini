"""Exercise the actual stock editor plugin with unmodified game sources in a staging copy."""
import sys,os,subprocess,tempfile,zipfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME,CACHE,STOCK,RECORDER,PIN,invoke,stage,save,sha,shutil,toolcheck,read
from cli import tree_hash
def verify_editor(src,expected,where,layout=None,renderer='canvas2d'):
    toolcheck()
    with tempfile.TemporaryDirectory(prefix='editor-',dir=CACHE) as wd:
        wd=Path(wd);project=wd/'input'
        stage(src.resolve(),project)
        cfg=project/'project.godot'
        with cfg.open('a',encoding='utf8') as f:f.write('\n[editor_plugins]\nenabled=PackedStringArray("res://addons/gdmini/plugin.cfg")\n')
        shutil.copytree(HOME/'addons/gdmini',project/'addons/gdmini')
        shutil.copyfile(HOME/'templates/export_presets.cfg',project/'export_presets.cfg')
        if renderer!='canvas2d':
            assert renderer=='webgl2'
            preset=project/'export_presets.cfg'
            preset.write_text(preset.read_text('utf8').replace('gdmini/renderer="canvas2d"',
                'gdmini/renderer="webgl2"'),'utf8',newline='\n')
        if layout is not None:
            preset=project/'export_presets.cfg'
            preset.write_text(preset.read_text('utf8').replace('gdmini/touch_layout=""',
                'gdmini/touch_layout="'+layout.resolve().as_posix()+'"'),'utf8',newline='\n')
        zip_path=wd/'project-output.zip'
        user=CACHE/'editor-profile';user.mkdir(exist_ok=True)
        env=dict(os.environ,GDMINI_SDK=str(HOME),GDMINI_RECORDER=str(RECORDER),
                 APPDATA=str(user),LOCALAPPDATA=str(user),PYTHONUTF8='1')
        invoke(STOCK,project,user,['--editor','--import'],env)
        p=subprocess.run([STOCK,'--headless','--verbose','--log-file',wd/'editor.log','--path',project,'--export-release','GDMini Douyin',zip_path],env=env,cwd=project,capture_output=True,timeout=210,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        text=(p.stdout+p.stderr).decode('utf8','replace')
        (CACHE/'editor-check.txt').write_text(text,'utf8')
        errors=[s for s in text.splitlines() if 'ERROR:' in s and not s.startswith('GDMINI_EXPORT_OK ') and not (s.strip()=='ERROR: Failed to read the root certificate store.' and 'Loaded builtin CA certificates' in text)]
        if p.returncode or 'GDMINI_EXPORT_OK' not in text or not zip_path.is_file() or errors:
            raise RuntimeError(f'See {CACHE / "editor-check.txt"} {p.returncode} '+str(errors[:2])[:640])
        with zipfile.ZipFile(zip_path) as z:
            assert z.testzip()==None
            files=z.namelist()
        h=sha(zip_path.read_bytes());ref=sha(expected.read_bytes())
        assert h==ref, (h,ref)
        result={'editor':PIN['editor_version'],'invocation':'--editor --import followed by --export-release GDMini Douyin','sdk':tree_hash()[0],'source':src.name,'same_as_cli':h==ref,'zip_sha256':h,'entries':files,'rc':p.returncode}
        save(where,result)
        print(result)
if __name__=='__main__':
    verify_editor(HOME/'tests/switch',HOME/'artifacts/verified/switch-douyin/export.zip',HOME/'records/editor.json')
