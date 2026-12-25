"""Author a new UID-based fixture with Godot. The serializer script does not ship with the game."""
import tempfile,sys,shutil
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME,CACHE,STOCK,PIN,invoke,stage,sha,save
def author(where,receipt):
    assert not where.exists() and not receipt.exists()
    with tempfile.TemporaryDirectory(dir=CACHE,prefix='project-') as d:
        wd=Path(d);project=wd/'src'
        stage(HOME/'tests/modern-src',project)
        plugin=project/'addons/author'
        plugin.mkdir(parents=True)
        shutil.copyfile(HOME/'tests/save_project.gd',plugin/'save_project.gd')
        (plugin/'plugin.cfg').write_text('[plugin]\nname="GDMini fixture author"\ndescription="Create one test scene"\nauthor="GDMini"\nversion="1"\nscript="save_project.gd"\n','utf8')
        invoke(STOCK,project,wd/'user',['--editor','--import'])
        with (project/'project.godot').open('a',encoding='utf8') as cfg:
            cfg.write('\n[editor_plugins]\nenabled=PackedStringArray("res://addons/author/plugin.cfg")\n')
        text=invoke(STOCK,project,wd/'user',['--editor','--quit-after','500'])
        assert 'SAVED_BY_ENGINE ' in text,text[-1000:]
        chosen=('dial.tscn','project.godot','control.gd','control.gd.uid')
        where.mkdir(parents=True)
        for name in chosen:shutil.copyfile(project/name,where/name)
        cfg=(where/'project.godot').read_text('utf8')
        scene=(where/'dial.tscn').read_text('utf8')
        assert 'run/main_scene="uid://' in cfg and 'uid="uid://' in scene
        summary={'editor':PIN['editor_version'],'message':next(l for l in text.splitlines() if 'SAVED_BY_ENGINE' in l),
                 'files':{name:sha((where/name).read_bytes()) for name in chosen},
                 'uid_entry':True,'node_ids':scene.count('unique_id='),'generator':'tests/save_project.gd'}
        save(receipt,summary);print(summary)
if __name__=='__main__':author(HOME/'tests/modern',HOME/'records/serialization.json')
