"""Synthetic encoded inputs exercise the delivery policy independently of the example games."""
from copy import deepcopy
from io import BytesIO
from pathlib import Path
from random import Random
import sys
import unittest

from PIL import Image,ImageCms

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import Unsupported,sha
from distribution import arrange,measure,enforce
from image_optimize import optimize_images
from tempfile import TemporaryDirectory

ENTRY='res://entry.tscn'
LEVEL='res://world/next.tscn'
SKY='res://background.png'
GLASS='res://world/glass.png'
ALIAS='res://world/glass-copy.png'
PROFILE=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
RULES={'version':1,'packages':[{'name':'world','roots':[LEVEL]}]}
COMPACT=dict(RULES,startup_pack_bytes=200000,media={'images':{'jpeg_quality':85,'rgb_bits':6,'min_bytes':0}})


def png(alpha=False,orientation=1,level=0):
    dst=BytesIO()
    image=Image.frombytes('RGBA' if alpha else 'RGB',(144,160),Random(1).randbytes(144*160*(4 if alpha else 3)))
    exif=Image.Exif()
    if orientation!=1:exif[274]=orientation
    image.save(dst,format='PNG',exif=exif,icc_profile=PROFILE,compress_level=level)
    return dst.getvalue()


def fixture():
    blobs={}
    textures={}
    for path,content in [(SKY,png()),(GLASS,png(True)),(ALIAS,png(True))]:
        key='assets/'+sha(content)+'.png'
        blobs[key]=content
        textures[path]=dict(asset=key,width=144,height=160)
    graph={p:dict(kind='PackedScene' if p.endswith('tscn') else 'Texture2D',
                  dependencies=d,startup=p in (ENTRY,SKY))
           for p,d in [(ENTRY,[SKY]),(SKY,[]),(LEVEL,[GLASS,ALIAS]),(GLASS,[]),(ALIAS,[])]}
    ir=dict(project=dict(entry=ENTRY),graph=graph,templates={},features=[dict(id='packages')],
            textures=textures,optional=[LEVEL])
    return ir,blobs


class Delivery(unittest.TestCase):
    def test_default_is_byte_exact_and_opt_in_is_cross_target(self):
        ir,files=fixture()
        initial=deepcopy(ir),files.copy()
        linked,physical,report=arrange(ir,files,RULES,'browser')
        self.assertNotIn('media',report)
        self.assertNotIn('startup',report)
        self.assertEqual(linked['textures'],ir['textures'])
        for key,row in report['files'].items():self.assertEqual(physical[row['path']],files[key])
        first=None
        for host in ('browser','module','douyin','wechat','taptap'):
            linked,physical,report=arrange(ir,files,COMPACT,host)
            self.assertEqual((ir,files),initial)
            self.assertEqual(report['startup'],['gmboot1'])
            self.assertEqual(report['resources'][LEVEL]['package'],'world')
            rows=report['media']['encodings']
            self.assertEqual(len(rows),2)
            self.assertGreater(report['media']['saved'],0)
            self.assertEqual(report['media']['saved'],sum(r['saved'] for r in rows))
            for row in rows:
                self.assertEqual(row['status'],'optimized')
                path=report['files'][row['output']]['path']
                self.assertEqual(sha(physical[path]),Path(row['output']).stem)
                self.assertEqual(linked['textures'][row['sources'][0]]['asset'],row['output'])
                with Image.open(BytesIO(physical[path])) as result:
                    self.assertEqual(result.info['icc_profile'],PROFILE)
                    self.assertEqual(result.size,(144,160))
                    if row['sources']==[SKY]:
                        self.assertEqual(result.format,'JPEG')
                        self.assertTrue(path.startswith('packs/gmboot1/'))
                    else:
                        self.assertEqual(result.format,'PNG')
                        self.assertTrue(path.startswith('packs/world/'))
                        self.assertEqual(row['sources'],sorted([GLASS,ALIAS]))
                        before=Image.open(BytesIO(files[row['asset']]))
                        self.assertEqual(result.getchannel('A').tobytes(),before.getchannel('A').tobytes())
                        self.assertLessEqual(row['max_rgb_delta'],2)
            identity=(linked['package_manifest'],report['logical_digest'],report['media'])
            if first is not None:self.assertEqual(identity,first)
            first=identity
            with TemporaryDirectory() as temp:
                out=Path(temp)
                physical['game.js']=b'main-code'
                for key,data in physical.items():
                    (out/key).parent.mkdir(parents=True,exist_ok=True)
                    (out/key).write_bytes(data)
                measure(report,out,{k:dict(bytes=len(v)) for k,v in physical.items()})
                enforce(report)
                self.assertEqual(report['startup_bytes'],report['total_bytes']-report['packages']['world']['bytes'])
                self.assertEqual(report['main_bytes'],len(b'main-code'))
                self.assertGreater(report['startup_bytes'],report['main_bytes'])
                self.assertEqual(report['total_bytes'],sum(map(len,physical.values())))

    def test_webp_preserves_transparency_and_logical_resource_paths(self):
        ir,files=fixture()
        initial=deepcopy(ir),files.copy()
        rules=dict(RULES,media={'images':{'webp_quality':82,'min_bytes':0}})
        linked,physical,report=arrange(ir,files,rules,'taptap')
        self.assertEqual((ir,files),initial)
        self.assertEqual(linked['textures'][GLASS]['asset'],linked['textures'][ALIAS]['asset'])
        self.assertEqual(report['resources'][GLASS]['package'],'world')
        self.assertEqual(len(report['media']['encodings']),2)
        for row in report['media']['encodings']:
            self.assertEqual(row['codec'],'webp')
            key=row['output']
            self.assertTrue(key.endswith('.webp'))
            data=physical[report['files'][key]['path']]
            self.assertEqual(Path(key).stem,sha(data))
            self.assertLess(len(data),len(files[row['asset']]))
            with Image.open(BytesIO(data)) as decoded,Image.open(BytesIO(files[row['asset']])) as original:
                self.assertEqual(decoded.format,'WEBP')
                self.assertEqual(decoded.info['icc_profile'],PROFILE)
                self.assertEqual(decoded.size,original.size)
                self.assertEqual(decoded.convert('RGBA').getchannel('A').tobytes(),
                                 original.convert('RGBA').getchannel('A').tobytes())

    def test_eligibility_dimensions_and_settings(self):
        ir,files=fixture()
        protected=ir['textures'][SKY]['asset']
        ir['ui']={'images':[protected]}
        rows=optimize_images(ir,files,dict(rgb_bits=5,min_bytes=0))
        self.assertIn(protected,files)
        self.assertEqual(next(r for r in rows if r['asset']==protected)['status'],'skipped')
        ir,files=fixture()
        original=ir['textures'][SKY]['asset']
        files[original]=png(orientation=3)
        rows=optimize_images(ir,files,dict(jpeg_quality=75,min_bytes=0))
        self.assertIn('orientation',next(r for r in rows if r['asset']==original)['reason'])
        ir['textures'][SKY]['width']=44
        with self.assertRaisesRegex(Unsupported,'IMAGE_OPTIMIZE_INPUT'):
            optimize_images(ir,files,dict(jpeg_quality=75,min_bytes=0))
        ir,files=fixture()
        for value in [None,1,{'unknown':{}},{'images':False},{'images':{'rgb_bits':True}},
                      {'images':{'rgb_bits':3}},{'images':{'jpeg_quality':101}},
                      {'images':{'webp_quality':49}},{'images':{'webp_quality':True}},
                      {'images':{'webp_quality':80,'jpeg_quality':80}},
                      {'images':{'webp_quality':80,'rgb_bits':6}},
                      {'images':{'min_bytes':-1}},{'audio':{'wav_rate':0}}]:
            with self.subTest(value=value),self.assertRaisesRegex(Unsupported,'PACKAGE_RULE|OPTIMIZE_OPTIONS'):
                arrange(ir,files,dict(RULES,media=value),'douyin')


if __name__=='__main__':unittest.main()
