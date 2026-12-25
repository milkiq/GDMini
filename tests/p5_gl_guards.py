"""Negative controls for the independent WebGL evidence gate. No GPU required."""
import copy
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'compat'))
from suite import HERE, discover, read, save, sha
from p5_gl import validate_driver, validate_trace, verify_manifest


class Evidence(unittest.TestCase):
    """Use real known-good traces but synthetic driver records to test the validator."""
    @classmethod
    def setUpClass(cls):
        cls.cases=discover()
        cls.lock=HERE/'golden'/read(HERE/'baseline.lock.json')['digest']

    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.folder=Path(work.name)
        self.spec=self.cases['modern']
        source=self.lock/'modern'/'js'
        shutil.copytree(source,self.folder/'js')
        env=read(source/'environment.json')
        env['driver']='webgl2'
        save(self.folder/'js/environment.json',env)
        self.meta={'modules':{'dist/webgl.js':6},'files':{'game.js':{'sha256':'7'*64}},
                   'toolchain':'1'*64,'archive':'2'*64}
        self.driver={
            'export':dict(type='webgl2',version='WebGL 2.0 (test)',renderer='test',
                          screen=self.spec['screen'],size=[int(x*self.spec['dpr']) for x in self.spec['screen']],
                          browser=env['browser'],dpr=self.spec['dpr'],presents=self.spec['frames']+1,
                          draws=8,glError=0,contextLost=False,script='7'*64,
                          attributes={'preserveDrawingBuffer':False},
                          images={p.name:sha(p.read_bytes()) for p in source.glob('frame-*.png')},
                          picks=[],mutations=0)}
        self.driver['observe']=dict(self.driver['export'],script='9'*64)
        self.driver=copy.deepcopy(self.driver)
        self.spec={k:v for k,v in self.spec.items() if k!='fault'}

    def one(self):
        validate_trace(self.spec,self.folder/'js',expected=True)
        validate_driver(self.spec,self.folder,self.meta,self.driver)

    def test_good_evidence(self):
        self.one()

    def test_no_fallback_empty_or_partial_draw(self):
        for k,v in [('type','canvas2d'),('version','WebGL 1.0'),('draws',0),('presents',1),
                    ('glError',1282),('contextLost',True),('script','9'*64),('mutations',1),
                    ('attributes',{'preserveDrawingBuffer':True}),
                    ('size',[10,10]),('dpr',0.5)]:
            with self.subTest(key=k):
                original=self.driver['export'][k]
                self.driver['export'][k]=v
                with self.assertRaises(ValueError):self.one()
                self.driver['export'][k]=original

    def test_no_observer_only_success(self):
        self.driver.pop('export')
        with self.assertRaises(ValueError):self.one()

    def test_no_canvas2d_package(self):
        self.meta['modules']={'dist/raster.js':15}
        with self.assertRaises(ValueError):self.one()

    def test_source_of_visual_evidence_matters(self):
        self.driver['observe']['images']=dict(self.driver['observe']['images'])
        self.driver['observe']['images']['frame-0001.png']='f'*64
        with self.assertRaises(ValueError):self.one()

    def test_missing_frame_invalidates_trace(self):
        (self.folder/'js/frame-0001.png').unlink()
        with self.assertRaises(ValueError):self.one()

    def test_digest_is_recomputed(self):
        f=self.folder/'js/frame-0001.png'
        f.write_bytes((self.folder/'js/frame-0004.png').read_bytes())
        with self.assertRaises(ValueError):self.one()

    def test_missing_physics_evidence_invalidates_trace(self):
        f=self.folder/'js/physics.json'
        save(f,read(f)[1:])
        with self.assertRaises(ValueError):self.one()

    def test_repeated_present_invalidates_timeline(self):
        spec=self.cases['glide.fps60']
        folder=self.folder/'session'
        shutil.copytree(self.lock/'glide.fps60/js',folder)
        env=read(folder/'environment.json')
        env['driver']='webgl2'
        save(folder/'environment.json',env)
        validate_trace(spec,folder,expected=True)
        timeline=read(folder/'timeline.json')
        timeline['present_ms'][2]=timeline['present_ms'][1]
        save(folder/'timeline.json',timeline)
        with self.assertRaises(ValueError):validate_trace(spec,folder,expected=True)

    def test_disappearing_negative_control_is_not_a_partial_pass(self):
        self.spec['fault']=self.cases['modern']['fault']
        with self.assertRaises(ValueError):self.one()

    def test_missing_profile_fails(self):
        with self.assertRaises(ValueError):verify_manifest({'a':{},'b':{}},{'a':{'passed':True}})
        with self.assertRaises(ValueError):verify_manifest({},{})


if __name__=='__main__':
    unittest.main(verbosity=2)
