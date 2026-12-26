"""Package ownership, cost and synchronous closure. No project-specific inputs."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from source import Unsupported
import ui
from packages import font_users, package_owners, plan_packages
from distribution import arrange


ENTRY = 'res://home.tscn'
LAZY = 'res://rooms/a.tscn'
OTHER = 'res://rooms/b.tscn'
SHARED = 'res://shared.png'
EXTRA = 'res://a.png'


def fixture():
    def item(kind, *deps, start=False):
        return dict(kind=kind, dependencies=list(deps), preloads=list(deps), startup=start)

    def scene(index):
        return {'nodes': [{'path': '.', 'type': 'Label', 'props': [
            ['gdmini_ui', {'k': 'UiStyle', 'v': {'fontIndex': index}}]]}]}

    ir = {
        'project': {'entry': ENTRY}, 'aliases': {'uid://scene': LAZY},
        'autoloads': [{'path': 'res://store.gd'}], 'optional': [LAZY, OTHER],
        'graph': {
            ENTRY: item('PackedScene', SHARED, start=True),
            'res://store.gd': item('GDScript', SHARED, start=True),
            SHARED: item('Texture2D', start=True),
            LAZY: item('PackedScene', SHARED, EXTRA, 'res://jingle.wav', 'res://branch.gd'),
            'res://branch.gd': item('GDScript', LAZY),
            EXTRA: item('Texture2D'),
            OTHER: item('PackedScene', 'res://alias.png'),
            'res://alias.png': item('Texture2D'),
            'res://jingle.wav': item('AudioStreamWAV')},
        'templates': {ENTRY: scene(0), LAZY: scene(1)},
        'ui': {'fonts': [{'pages': ['assets/display.png']}, {'pages': ['assets/title.png']}],
               'images': ['assets/display.png', 'assets/title.png']},
        'catalog': {'res://jingle.wav': {'asset': 'assets/sound.wav', 'kind': 'AudioStreamWAV',
                                         'frames': 200, 'stereo': True}},
        'textures': {
            SHARED: {'asset': 'assets/sky.png', 'width': 16, 'height': 4},
            'res://alias.png': {'asset': 'assets/sky.png', 'width': 16, 'height': 4},
            EXTRA: {'asset': 'assets/extra.png', 'width': 8, 'height': 7}},
        'package_data': {'assets/map.json': {'owners': [LAZY], 'role': 'tiles'}}}
    files = {'assets/' + k: v for k, v in {
        'sky.png': b'shared', 'extra.png': b'extra', 'display.png': b'menu',
        'title.png': b'title', 'sound.wav': b'pcm', 'map.json': b'[1,2,3]',
        'OpenSans-OFL.txt': b'copyright'}.items()}
    rules = {'version': 1, 'packages': [{'name': 'rooms', 'roots': ['res://rooms/']}]}
    return ir, files, rules


class Packaging(unittest.TestCase):
    def test_install_packs_do_not_change_logical_readiness(self):
        ir,files,rules=fixture()
        base,_,_=plan_packages(ir,files,rules,'douyin')
        rules['startup_pack_bytes']=16
        previous=None
        for target in ['douyin','browser','module','wechat','taptap']:
            current,physical,report=plan_packages(ir,dict(reversed(list(files.items()))),rules,target)
            self.assertEqual(current['startup'],['gmboot1','gmboot2'])
            self.assertEqual(current['packages'],base['packages'])
            self.assertEqual(current['resources'],base['resources'])
            self.assertEqual(report['startup'],current['startup'])
            for name in current['startup']:
                self.assertLessEqual(report['packages'][name]['bytes'],16)
                self.assertEqual('packs/'+name+'/game.js' in physical,target not in ('browser','module'))
            for key,value in current['assets'].items():
                self.assertEqual(physical[value['path']],files[key])
                self.assertEqual(value['path'].startswith('packs/gmboot'),key in base['packages']['main']['assets'])
            self.assertTrue(current['assets']['assets/extra.png']['path'].startswith('packs/rooms/'))
            self.assertIn('assets/OpenSans-OFL.txt',physical)
            if previous:self.assertEqual(current,previous)
            previous=current
        for size in (True,None,0,8,15.9,2**53):
            with self.assertRaisesRegex(Unsupported,'PACKAGE_RULE'):
                plan_packages(ir,files,dict(rules,startup_pack_bytes=size),'douyin')
        with self.assertRaisesRegex(Unsupported,'PACKAGE_BUDGET.*sky'):
            plan_packages(ir,files,dict(rules,startup_pack_bytes=13),'douyin')
        rules['packages'][0]['name']='GMboot1'
        with self.assertRaisesRegex(Unsupported,'PACKAGE_RULE'):
            plan_packages(ir,files,rules,'douyin')

    def test_script_resource_payloads_follow_package_ownership_and_content_hashes(self):
        a='res://late/a.tres'
        b='res://late/b.tres'
        short='res://short.tres'
        def record(word):
            return {'kind':'Resource','props':[
              ['caption',word],['flags',{'k':'Array','v':[False,1,None,2.5]}],
              ['entries',{'k':'Dictionary','v':[[3,'integer'],['3','string'],[True,'boolean']]}],
              ['icon',{'k':'Texture2D','path':SHARED}]]}
        ir={'features':[{'id':'packages'}],'templates':{},'project':{'entry':ENTRY},
            'graph':{ENTRY:{'kind':'PackedScene','dependencies':[short]},
                     **{p:{'kind':'Resource','dependencies':[SHARED]} for p in (a,b,short)},
                     SHARED:{'kind':'Texture2D'}},
            'catalog':{a:record('Delayed'),b:record('Delayed'),short:record('Tiny')}}
        rules={'version':1,'packages':[{'name':'extra','roots':['res://late/']}]}
        original=copy.deepcopy(ir)
        linked,files,report=arrange(ir,{},rules,'douyin')
        self.assertEqual(ir,original)
        self.assertEqual(linked['catalog'][short],ir['catalog'][short])
        for p in (a,b):
            fields=dict(linked['catalog'][p]['props'])
            self.assertEqual(fields['icon'],dict(ir['catalog'][p]['props'])['icon'])
            self.assertEqual([fields[k]['index'] for k in ('caption','flags','entries')],[0,1,2])
        self.assertEqual(len(report['files']),1)
        key,info=next(iter(report['files'].items()))
        self.assertEqual(info['roles'],['resource'])
        self.assertEqual(info['resources'],[a,b])
        self.assertEqual(info['package'],'extra')
        self.assertTrue(info['path'].startswith('packs/extra/assets/'))
        self.assertEqual(hashlib.sha256(files[info['path']]).hexdigest(),info['sha256'])
        self.assertEqual(json.loads(files[info['path']]),[1,'Delayed',[0,False,1,None,2.5],[1,3,'integer','3','string',True,'boolean']])
        self.assertEqual(key,fields['caption']['asset'])
        _,files,meta=arrange(ir,{},None,'module')
        self.assertEqual(files,{})
        self.assertEqual(meta['files'],{})
        ir['catalog'][short]=record('Large'*500)
        _,files,meta=arrange(ir,{},None,'module')
        self.assertEqual(len(files),1)
        self.assertEqual(next(iter(meta['files'].values()))['package'],'main')
        ir['features']=[]
        self.assertEqual(arrange(ir,{},None,'module'),(ir,{},None))
        ir['features']=[{'id':'packages'}]
        for value in [float('inf'),2**63,{'k':'Dictionary','v':[[1,'a'],[1,'b']]},
                      {'k':'Dictionary','v':[[None,'bad']]}]:
            ir['catalog'][a]['props'][1][1]={'k':'Array','v':[value]}
            with self.assertRaisesRegex(Unsupported,'PACKAGE_DATA'):
                arrange(ir,{},rules,'douyin')

    def test_layout_and_coverage(self):
        ir, files, rules = fixture()
        initial = copy.deepcopy((ir, files, rules))
        manifest, out, report = plan_packages(ir, files, rules, 'douyin')
        self.assertEqual((ir, files, rules), initial)
        self.assertEqual(font_users(ir), {0: [ENTRY], 1: [LAZY]})
        self.assertEqual(manifest['resources'][LAZY], 'rooms')
        self.assertNotIn(SHARED, manifest['resources'])
        self.assertEqual(manifest['packages']['main']['assets'], ['assets/display.png', 'assets/sky.png'])
        self.assertEqual(manifest['packages']['rooms']['assets'], [
            'assets/extra.png', 'assets/map.json', 'assets/sound.wav', 'assets/title.png'])
        self.assertIn('assets/OpenSans-OFL.txt', out)
        self.assertIn('packs/rooms/game.js', out)
        self.assertNotIn('assets/sound.wav', out)
        self.assertEqual(out['packs/rooms/assets/sound.wav'], b'pcm')
        self.assertEqual(report['subpackages'], [{'name': 'rooms', 'root': 'packs/rooms/'}])
        self.assertEqual(report['total_bytes'], sum(map(len, out.values())))
        self.assertEqual(report['packages']['main']['bytes'], sum(len(d) for k, d in out.items() if not k.startswith('packs/')))
        self.assertEqual(report['files']['assets/sky.png']['resources'], ['res://alias.png', SHARED])
        self.assertEqual(report['files']['assets/sound.wav']['decoded_bytes'], 1600)
        self.assertEqual(report['files']['assets/extra.png']['decoded_bytes'], 224)
        self.assertEqual(report['files']['assets/map.json']['roles'], ['tiles'])
        self.assertEqual(report['files']['assets/title.png']['roles'], ['font'])
        for key, detail in manifest['assets'].items():
            data = out[detail['path']]
            self.assertEqual(len(data), detail['bytes'])
            self.assertEqual(hashlib.sha256(data).hexdigest(), report['files'][key]['sha256'])
            self.assertIsInstance(detail['crc32'], int)
        for obj in (ir['graph'], files, ir['templates']):
            entries = list(obj.items())[::-1]
            obj.clear()
            obj.update(entries)
        self.assertEqual(plan_packages(ir, files, rules, 'douyin'), (manifest, out, report))
        for platform in ('wechat', 'taptap', 'browser', 'module'):
            second, layout, _ = plan_packages(ir, files, rules, platform)
            self.assertEqual(manifest, second)
            self.assertEqual('packs/rooms/game.js' in layout, platform in ('wechat', 'taptap'))

    def test_uid_ownership_and_main_cost(self):
        ir, files, rules = fixture()
        rules['packages'][0]['roots'] = ['uid://scene']
        a, before, report = plan_packages(ir, files, rules, 'browser')
        self.assertNotIn(OTHER, a['resources'])
        self.assertEqual(report['resources'][EXTRA]['chain'], [LAZY, EXTRA])
        files['assets/extra.png'] *= 5000
        _, after, cost = plan_packages(ir, files, rules, 'browser')
        self.assertEqual(report['packages']['main'], cost['packages']['main'])
        self.assertEqual({k: d for k, d in before.items() if not k.startswith('packs/')},
                         {k: d for k, d in after.items() if not k.startswith('packs/')})
        self.assertGreater(cost['total_bytes'], report['total_bytes'])

    def test_conflict_chains_cross_group_promotion_and_budget(self):
        ir, files, rules = fixture()
        ir['graph']['res://store.gd']['dependencies'].append(LAZY)
        with self.assertRaisesRegex(Unsupported, 'PACKAGE_CONFLICT.*store.gd.*a.tscn'):
            plan_packages(ir, files, rules, 'browser')
        rules['strict'] = False
        _, _, report = plan_packages(ir, files, rules, 'browser')
        self.assertEqual(report['resources'][LAZY]['chain'], ['res://store.gd', LAZY])
        self.assertTrue(report['promotions'])
        rules['main_budget'] = 1
        with self.assertRaisesRegex(Unsupported, 'PACKAGE_BUDGET'):
            plan_packages(ir, files, rules, 'douyin')
        ir, files, rules = fixture()
        rules['packages'] = [{'name': 'zone_a', 'roots': [LAZY]}, {'name': 'zone_b', 'roots': [OTHER]}]
        ir['graph'][OTHER]['dependencies'].append(EXTRA)
        manifest, _, report = plan_packages(ir, files, rules, 'browser')
        self.assertEqual(report['resources'][EXTRA]['package'], 'main')
        self.assertIn('assets/extra.png', manifest['packages']['main']['assets'])
        self.assertTrue(any(p['resource'] == EXTRA for p in report['promotions']))

    def test_invalid_inputs_fail_before_publishing(self):
        for change, code in [
            (lambda i, f, r: r.update(version=99), 'PACKAGE_RULE'),
            (lambda i, f, r: r.update(strict='off'), 'PACKAGE_RULE'),
            (lambda i, f, r: r.update(main_budget=-1), 'PACKAGE_RULE'),
            (lambda i, f, r: r['packages'][0].update(name='../a'), 'PACKAGE_RULE'),
            (lambda i, f, r: r['packages'][0].update(name='constructor'), 'PACKAGE_RULE'),
            (lambda i, f, r: r['packages'][0].update(roots=['res://missing/']), 'PACKAGE_ROOT'),
            (lambda i, f, r: r['packages'].append({'name': 'extra', 'roots': [LAZY]}), 'PACKAGE_CONFLICT'),
            (lambda i, f, r: i['graph'].pop(EXTRA), 'MISSING_RESOURCE.*a.tscn.*a.png'),
            (lambda i, f, r: f.pop('assets/title.png'), 'PACKAGE_FILE'),
            (lambda i, f, r: f.update({'assets/../../escape': b'x'}), 'PACKAGE_FILE'),
            (lambda i, f, r: f.update({'assets/map.json': b'{broken'}), 'PACKAGE_DATA')]:
            with self.subTest(code=code):
                ir, files, rules = fixture()
                change(ir, files, rules)
                with self.assertRaisesRegex(Unsupported, code):
                    plan_packages(ir, files, rules, 'browser')

    def test_font_jobs_are_local_but_single_package_is_unchanged(self):
        ir, _, rules = fixture()
        owners = package_owners(ir, rules)
        events = [dict(path='res://branch.gd', events=[
            {'op':'write_set_named','name':'text','target':{'t':'Label'}},
            {'op':'add_or_get_constant','constant':{'t':'String','v':'LATE_SCRIPT'}}]),
            dict(path='res://store.gd',events=[
                {'op':'write_set_named','name':'text','target':{'t':'Resource'}},
                {'op':'add_or_get_constant','constant':{'t':'String','v':'INTERNAL_SQL'}}])]
        for single in (True, False):
            raw = {'scenes': {p: {'nodes': [{'type': 'Label', 'path': '.', 'props': [['text', text]]}]}
                              for p, text in ((ENTRY, 'HOME'), (LAZY, 'LATE'))}}
            with patch.object(ui, 'settings', return_value={}), patch.object(ui, 'bake') as bake:
                ui.prepare(Path('.'), raw, Mock(), events, None if single else owners)
                jobs = bake.call_args.args[1]
            self.assertEqual(len(jobs), 1 if single else 2)
            first = next(j for j in jobs if 'HOME' in j['required'])
            second = next(j for j in jobs if 'LATE' in j['required'])
            self.assertEqual('LATE' in first['required'], single)
            self.assertEqual('LATE_SCRIPT' in first['optional'], single)
            self.assertIn('LATE_SCRIPT', second['optional'])
            self.assertEqual('INTERNAL_SQL' in first['optional'], single)
            self.assertEqual('INTERNAL_SQL' in second['optional'], single)

    def test_mixed_literal_records_keep_case_conversions_local(self):
        script = 'res://branch.gd'
        owners = {LAZY: 'rooms', script: 'rooms'}
        raw = {'scenes': {path: {'nodes': [{'type': 'Label', 'path': '.', 'props': [['text', text]]}]}
                          for path, text in ((ENTRY, 'Home'), (LAZY, 'Late'))}}
        events = [
            dict(path=script, events=[
                {'op': 'write_set_named', 'name': 'text', 'target': {'t': 'Label'}},
                {'op': 'add_or_get_constant', 'out': 0, 'constant': {'t': 'String', 'v': 'Room'}},
                {'op': 'add_or_get_constant', 'constant': {'t': 'String', 'v': 'Door\nWindow'}},
                {'op': 'write_call_builtin_type', 'method': 'to_upper', 'base': {'m': 'const', 'i': 0}}]),
            dict(path=script, events=[
                {'op': 'write_call_builtin_type', 'method': 'to_lower', 'base': {'m': 'const', 'i': 0}},
                {'op': 'add_or_get_constant', 'out': 1, 'constant': {'t': 'String', 'v': 'Key'}},
                {'op': 'write_call_builtin_type', 'method': 'to_lower', 'base': {'m': 'const', 'i': 1}}])]
        with patch.object(ui, 'settings', return_value={}), patch.object(ui, 'bake') as bake:
            ui.prepare(Path('.'), raw, Mock(), events, owners)
            jobs = bake.call_args.args[1]
        main = next(job for job in jobs if 'Home' in job['required'])
        late = next(job for job in jobs if 'Late' in job['required'])
        expected = {'Room', 'ROOM', 'Door', 'Window', 'Key', 'key'}
        self.assertTrue(expected.issubset(late['optional']))
        self.assertTrue(expected.isdisjoint(main['optional']))
        self.assertTrue({'room', 'DOOR', 'WINDOW'}.isdisjoint(late['optional']))

    def test_package_without_text_sink_does_not_rasterize_unrelated_scripts(self):
        raw = {'scenes': {ENTRY: {'nodes':[{'type':'Label','path':'.','props':[['text','HOME']]}]}}}
        events = [dict(path='res://store.gd',events=[
            {'op':'add_or_get_constant','constant':{'t':'String','v':'INTERNAL_SQL'}}])]
        with patch.object(ui,'settings',return_value={}),patch.object(ui,'bake') as bake:
            ui.prepare(Path('.'),raw,Mock(),events,{ENTRY:'main'})
            self.assertNotIn('INTERNAL_SQL',bake.call_args.args[1][0]['optional'])

    def test_resource_strings_follow_ui_assignment_font_and_physical_owner(self):
        # Synthetic recorder rows describe a tooltip using two unrelated fields
        # from arbitrary nested data; all names are fixture-specific.
        owner='res://inventory.gd'
        rich='res://line.gd'
        actor='res://widget.tscn'
        book='res://items.tres'
        more='res://chapter.tres'
        def data(title,body):
            item={'k':'Dictionary','v':[['title_key',title],['description',body],['secret','NEVER_RENDER']]}
            return {'kind':'Resource','props':[['content',{'k':'Array','v':[item]}],['checksum','DO_NOT_BAKE']]}
        def label(name,size,**extra):
            return dict(name=name,path='./'+name,type='RichTextLabel',props=[],ui={'font_size':size},**extra)
        raw={'scripts':{owner:{'base':'Control'},rich:{'base':'RichTextLabel'}},
             'catalog':{book:data('ITEM_TITLE','ITEM_STORY'),more:data('LATE_TITLE','LATE_STORY')},
             'scenes':{
                ENTRY:{'nodes':[dict(name='Inventory',path='.',type='Control',script=owner,props=[]),
                                label('Caption',20,unique_name_in_owner=True),label('Prompt',30),
                                dict(label('Body',40),type='',instance=actor)]},
                actor:{'nodes':[dict(label('Body',16),path='.',script=rich)]},
                LAZY:{'nodes':[dict(label('LocalBody',40),path='.',script=rich)]}}}
        temp={'m':'temp','i':0,'t':'Variant'}
        member={'m':'member','i':1,'name':'tip','t':'RichTextLabel'}
        events=[dict(path=rich,events=[
            {'op':'write_get_named','source':{'t':'Dictionary'},'name':'description','target':temp},
            {'op':'write_set_member','name':'text','value':temp}]),
            dict(path=owner,events=[
            {'op':'write_get_named','source':{'t':'Variant'},'name':'title_key','target':temp},
            {'op':'write_call_method_bind','method':{'name':'tr','class':'Object'},'arguments':[temp],'target':temp},
            {'op':'write_set_named','name':'text','target':member,'source':temp}]),
            dict(path=owner,events=[
            {'op':'write_start','function_name':'@implicit_ready'},
            {'op':'add_or_get_constant','out':1,'constant':{'t':'NodePath','v':'%Caption'}},
            {'op':'write_call_method_bind_validated','arguments':[{'m':'const','i':1}],'base':{'m':'self'},
             'method':{'class':'Node','name':'get_node'},'target':temp},
            {'op':'write_assign_with_conversion','source':temp,'target':member}])]
        with patch.object(ui,'settings',return_value={}),patch.object(ui,'bake') as bake:
            ui.prepare(Path('.'),raw,Mock(),events,{LAZY:'chapter',more:'chapter'})
            jobs=bake.call_args.args[1]
        def baked(size,late=False):
            return next(set(j['required']) for j in jobs if j['size']==size and ('base' in j)==late)
        self.assertIn('ITEM_TITLE',baked(20))
        self.assertNotIn('ITEM_STORY',baked(20))
        self.assertNotIn('ITEM_TITLE',baked(30))
        self.assertIn('ITEM_STORY',baked(40))
        self.assertNotIn('ITEM_TITLE',baked(40))
        self.assertNotIn('LATE_STORY',baked(40))
        self.assertIn('LATE_STORY',baked(40,True))
        for job in jobs:
            self.assertFalse({'NEVER_RENDER','DO_NOT_BAKE'}.intersection(job['required']+job['optional']))


if __name__ == '__main__':
    unittest.main()
