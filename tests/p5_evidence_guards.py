"""Negative controls for the P5 event, module and release evidence gates."""
import copy
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'compat'))
from p5_reference import ROOT,verify,inspect
from p5_evidence import count_fields, MINIMUM, SUITES
from suite import save,read


class EvidenceGuards(unittest.TestCase):
    def test_complete(self):
        self.assertEqual(set(MINIMUM),set(SUITES))
        self.assertEqual({k:len(v['frames']) for k,v in verify().items()},{'timeline':36,'tween':17})

    def test_native_image_replaced(self):
        with tempfile.TemporaryDirectory() as folder:
            dest=Path(folder)/'golden'
            shutil.copytree(ROOT,dest)
            a,b,*_=dest.glob('*.png')
            shutil.copyfile(b,a)
            with self.assertRaises(ValueError):verify(dest)

    def test_reference_event_rename(self):
        with tempfile.TemporaryDirectory() as folder:
            dest=Path(folder)/'golden'
            shutil.copytree(ROOT,dest)
            original=read(dest/'index.json')
            original['suites']['timeline']['frames'][0]['event']='ready_renamed'
            save(dest/'index.json',original)
            with self.assertRaises(ValueError):verify(dest)

    def test_skip_event_state(self):
        with tempfile.TemporaryDirectory() as folder:
            dest=Path(folder)
            states=read(ROOT/'timeline.json')
            save(dest/'stock.json',states)
            save(dest/'js.json',states[:-1])
            with self.assertRaisesRegex(ValueError,'event states'):
                inspect('timeline',dest,verify()['timeline'])

    def test_missing_backend(self):
        with tempfile.TemporaryDirectory() as folder:
            dest=Path(folder)
            for p in ('stock','js'):shutil.copyfile(ROOT/'tween.json',dest/(p+'.json'))
            spec=verify()['tween']
            (dest/'godot').mkdir()
            for row in spec['frames']:
                shutil.copyfile(ROOT/(row['reference']+'.png'),dest/'godot'/('event-%03d.png'%row['ordinal']))
            with self.assertRaisesRegex(ValueError,'canvas2d'):
                inspect('tween',dest,spec)

    def test_no_partial_pass(self):
        for suite,rules in MINIMUM.items():
            complete={}
            for key,value in rules.items():
                row=complete
                *path,last=key.split('.')
                for k in path:row=row.setdefault(k,{})
                row[last]=value
            self.assertEqual(count_fields(suite,complete),rules)
            for key,value in rules.items():
                with self.subTest(suite=suite,field=key):
                    for bad in (None,True,value-1):
                        with self.assertRaises(ValueError):count_fields(suite,self.broken(complete,key,bad))

    @staticmethod
    def broken(complete,key,value):
        result=copy.deepcopy(complete)
        row=result
        *path,last=key.split('.')
        for field in path:row=row[field]
        row[last]=value
        return result


if __name__=='__main__':unittest.main(verbosity=2)
