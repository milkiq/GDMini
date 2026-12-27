"""2D release variants modify only a disposable copy, with strict context."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'build'))
from export_variant import read_variant, apply_variant
from project_config import validate_config
from source import stage, Unsupported


class ExportVariant(unittest.TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.src=self.root/'source'
        self.dst=self.root/'staged'
        self.src.mkdir()
        (self.src/'project.godot').write_text(
            'config_version=5\n[application]\nconfig/name="Test"\n[audio]\n'
            'buses/default_bus_layout="res://mix.tres"\n[editor_plugins]\nenabled=[]\n'
            '[rendering]\ntextures/canvas_textures/default_texture_filter=2\n','utf8')
        (self.src/'main.gd').write_bytes(b'extends Node\r\nvar one=1\r\nvar two=2\r\n')
        (self.src/'beat.ogg.import').write_text('[remap]\npath="res://project.ogg"\n[params]\nloop=false\nloop_offset=0\n','utf8')
        stage(self.src,self.dst)
        self.spec={'version':1,'settings':{'audio/buses/default_bus_layout':None,
            'rendering/textures/canvas_textures/default_texture_filter':1,
            'gdmini/audio/sync_looping_audio':True,'gdmini/rendering/defer_texture_uploads':True},
            'patches':{'res://main.gd':[{'before':'var one=1','after':'var one=11'}],
                       'res://beat.ogg.import':[{'before':'loop=false\nloop_offset=0','after':'loop=true\nloop_offset=12.5'}]}}

    def test_exact_changed_files_and_settings(self):
        declaration=self.src/'variant.json'
        declaration.write_text(json.dumps(self.spec),'utf8')
        spec,info=read_variant(self.src,declaration)
        self.assertEqual(info['changed'],['res://beat.ogg.import','res://main.gd'])
        apply_variant(self.dst,spec)
        self.assertEqual((self.dst/'main.gd').read_text('utf8'),'extends Node\nvar one=11\nvar two=2\n')
        self.assertIn(b'one=1\r\n',(self.src/'main.gd').read_bytes())
        self.assertIn('loop=true\nloop_offset=12.5',(self.dst/'beat.ogg.import').read_text('utf8'))
        config=(self.dst/'project.godot').read_text('utf8')
        self.assertNotIn('editor_plugins',config)
        self.assertNotIn('default_bus_layout',config)
        self.assertIn('default_texture_filter=1',config)
        self.assertIn('audio/sync_looping_audio=true',config)
        self.assertIn('rendering/defer_texture_uploads=true',config)
        self.assertIn('default_bus_layout',(self.src/'project.godot').read_text('utf8'))
        with self.assertRaisesRegex(Unsupported,'VARIANT_MISMATCH'):
            apply_variant(self.dst,spec)

    def test_rejects_ambiguous_stale_and_overlapping_context_without_partial_application(self):
        before=(self.dst/'main.gd').read_bytes()
        for edits in [[('x=0','x=1')],[('var ','')],[('one=1','two'),('=1','!')],[('','bad')]]:
            with self.subTest(edits=edits),self.assertRaises(Unsupported):
                apply_variant(self.dst,{'patches':{'res://main.gd':[dict(before=a,after=b) for a,b in edits]}})
        self.spec['patches']['res://beat.ogg.import']=[dict(before='res://project.ogg',after='../elsewhere')]
        with self.assertRaisesRegex(Unsupported,'only existing Ogg'):
            apply_variant(self.dst,self.spec)
        self.assertEqual((self.dst/'main.gd').read_bytes(),before)

    def test_cannot_change_ogg_keys_or_move_them_out_of_params(self):
        for old,new in [('loop=false','loop_offset=5'),('loop_offset=0','loop=false'),
                        ('loop=false',''),('loop=false','loop=?'),('loop_offset=0','loop_offset=-2')]:
            with self.subTest(new=new),self.assertRaisesRegex(Unsupported,'only existing Ogg'):
                apply_variant(self.dst,{'patches':{'res://beat.ogg.import':[dict(before=old,after=new)]}})
        path=self.dst/'beat.ogg.import'
        path.write_text('[remap]\nloop=false\n[params]\nloop_offset=0\n','utf8')
        with self.assertRaisesRegex(Unsupported,'only existing Ogg'):
            apply_variant(self.dst,{'patches':{'res://beat.ogg.import':[dict(before='loop=false',after='loop=true')]}})

    def test_closed_paths_types_and_settings(self):
        outer=self.root/'outside.json'
        outer.write_text('{}','utf8')
        with self.assertRaises(Unsupported):
            read_variant(self.src,outer)
        for key in ('../../outside.gd','res://../outside.gd','res://addons/foo.gd','res://project.godot',
                    'res://.hidden/main.gd','res://C:/drive.gd','res://bad\\name.gd','res://missing.gd'):
            with self.subTest(key=key),self.assertRaises(Unsupported):
                apply_variant(self.dst,{'patches':{key:[dict(before='one',after='bad')]}})
        for key,value in [('gdmini/audio/sync_looping_audio',1),('application/run/main_scene','other'),
                          ('editor_plugins/enabled',True),('autoload/No',False)]:
            with self.subTest(key=key),self.assertRaises(Unsupported):
                apply_variant(self.dst,{'settings':{key:value}})
        with self.assertRaises(Unsupported):
            validate_config(dict(version=1,options=dict(variant={})))
        broken=self.src/'broken.json'
        for data in ['{"version":1,"version":1}','{"version":true}','{"version":1,"command":"test"}']:
            broken.write_text(data,'utf8')
            with self.assertRaises(Unsupported):
                read_variant(self.src,broken)


if __name__=='__main__':
    unittest.main()
