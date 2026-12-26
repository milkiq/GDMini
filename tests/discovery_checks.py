from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'build'))
from source import Unsupported, save, read
from discovery import scan, sites, snapshot, verify_request, commit, install
from diagnostics import explain
from p6_script_resources import resource_scope
from dependencies import references
from p6_import_settings import fixture


def record(*events):
    return dict(path='res://player.gd',events=[dict(op='write_start',function_name='play'),
        dict(op='write_newline',line=12),*events,dict(op='write_end')])


class Adaptation(unittest.TestCase):
    def setUp(self):
        scratch=tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.project=fixture(Path(scratch.name).resolve()/'game')
        self.path=self.project/'gdmini.resources.json'

    def test_kinds_and_false_positives(self):
        arg=dict(m='arg',i=0,t='String')
        literal=dict(m='const',i=1)
        def call(name,ty='Object',key=arg):
            return dict(op='write_call',function_name=name,base={'t':ty},arguments=[key])
        row=record(call('get'),call('set'),call('get','Dictionary'),call('call','Callable'),
            call('callv'),call('call',key=literal),call('get_method_list'),
            dict(op='write_construct',type='Callable',arguments=[{},arg]),
            dict(op='write_call_native_static',method='open',**{'class':'FileAccess'},arguments=[arg]),
            dict(op='write_call_native_static_validated',method={'class':'FileAccess','name':'get_file_as_string'},arguments=[arg]),
            dict(op='write_call_method_bind',method={'class':'ProjectSettings','name':'get_global_class_list'}),
            dict(op='write_call_method_bind',method={'class':'SceneTree','name':'change_scene_to_file'},arguments=[arg]))
        found=list(sites([row]))
        self.assertEqual([s['kind'] for s in found],['dynamicProperties']*2+['dynamicMethods','scriptMetadata',
                         'dynamicMethods','dataFiles','dataFiles','dynamicClasses','staticOnly'])
        self.assertTrue(all(s['where']=='res://player.gd:12' for s in found))

    def test_implicit_merge_and_import_advice(self):
        row=record(dict(op='write_call_gdscript_utility',function='load',arguments=[{'m':'arg'}]))
        def capture(*args,discovery,**kw):
            discovery.update(records=[row],scene={'scripts':{}},templates=['res://entry.tscn'])
            return None,[],[]
        with patch('discovery.extract',capture):
            result=scan(self.project,self.path,False,None)
        self.assertEqual(result['importSuggestion']['settings'],{'sample_tool/check_online':False})
        self.assertEqual(result['draft']['resources'],['res://entry.tscn'])
        self.assertFalse(self.path.exists())
        self.assertEqual(list(references([row],discover=True)),[])
        with self.assertRaises(Unsupported):
            list(references([row]))
        with self.assertRaises(Unsupported):
            resource_scope(dict(version=1,resources=[]))
        self.assertNotIn('dynamicMethods',resource_scope(dict(version=1,dynamicProperties=['total'])))

    def test_merge(self):
        base=dict(version=1,dataFiles=['res://a.txt'],dynamicMethods=[],dynamicProperties={'res://counter.gd':['total']})
        save(self.path,base)
        rev,original=snapshot(self.path)
        report=dict(path=str(self.path),revision=rev,draft=dict(original,resources=['res://leaf.tscn']))
        for bad in [dict(dynamicMethods=['go']),dict(dataFiles=[]),dict(dynamicProperties={}),dict(includeLinked=True)]:
            if 'dynamicMethods' in bad:
                verify_request(self.project,self.path,dict(report,draft=dict(original,**bad)))
            else:
                with self.assertRaises(Unsupported):
                    verify_request(self.project,self.path,dict(report,draft=dict(original,**bad)))
        commit(self.project,self.path,report)
        self.assertEqual(read(self.path),report['draft'])
        with self.assertRaisesRegex(Unsupported,'SCAN_CONFLICT'):
            commit(self.project,self.path,report)
        self.path.write_text('{"version":1,"version":1,"dynamicMethods":[]}')
        with self.assertRaisesRegex(Unsupported,'RESOURCE_SCOPE'):
            snapshot(self.path)
        for path in (self.project.parent/'bad.json',self.project/'gdmini.json',self.project/'addons/other.json'):
            with self.assertRaisesRegex(Unsupported,'SCAN_PATH'):
                verify_request(self.project,path,report)

    def test_diagnostics(self):
        for code in ('RESOURCE_LITERAL','FILE_SCOPE','PROPERTY_SCOPE','METHOD_SCOPE','METADATA_SCOPE','CLASS_SCOPE'):
            issue=dict(code=code,where='res://actor.gd',feature='load' if code=='RESOURCE_LITERAL' else 'health',
                       detail='declare dynamic paths')
            advice=explain(issue)['diagnosis']
            resource_scope(advice['example'])
            self.assertFalse(advice['automatic'])
        for op in ('load_threaded_request','change_scene_to_file'):
            self.assertNotIn('example',explain(dict(code='RESOURCE_LITERAL',feature=op))['diagnosis'])
        for code in ('SCENE_MISMATCH','FRONTEND','AUDIO_OPTIMIZE_TOOL','IMPORT_SETTINGS'):
            self.assertTrue(explain(dict(code=code))['diagnosis']['hint'])

    def test_skill(self):
        folder=Path(install(self.project)['path'])
        skill=folder/'SKILL.md'
        self.assertTrue(skill.is_file())
        self.assertEqual(len(list((folder/'references').glob('*.md'))),4)
        skill.write_text('local edit')
        with self.assertRaisesRegex(Unsupported,'SKILL_INSTALL'):
            install(self.project)
        self.assertEqual(skill.read_text(),'local edit')


if __name__=='__main__':
    unittest.main()
