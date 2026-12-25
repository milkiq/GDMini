"""Tests of the tests. No Godot, Chrome, or external fixtures required."""
import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
from PIL import Image
import baseline
from behavior import anchors,compare_behavior
from checks import differences,equal,load_trace,regression,verify_picks
from images import cross,load_image,filename
from obligations import obligations,surface
from suite import discover,validate,save,read,HERE,require,capture_ids


class Guards(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.cases=discover()

    def test_decorated_window_does_not_change_fixed_viewport_contract(self):
        from official import check_surface
        f=self.root/'image.png'
        meta={'window':[152,128]}
        Image.new('RGBA',(128,128)).save(f)
        check_surface(meta,[128,128],False,f)
        with self.assertRaises(ValueError):check_surface(meta,[128,128],True,f)
        with self.assertRaises(ValueError):check_surface(meta,[152,128],True,f)
        Image.new('RGBA',(152,128)).save(f)
        check_surface(meta,[152,128],True,f)
        with self.assertRaises(ValueError):check_surface(meta,[128,128],False,f)

    def test_native_surface_uses_real_texels_and_rejects_low_resolution(self):
        s=copy.deepcopy(self.cases['filters'])
        s['compare']['reference']='native'
        s['screen']=[512,288]
        validate(s)
        high=np.full((288,512,4),255,dtype=np.int16)
        high[12,33]=[27,77,13,255]
        self.assertFalse(cross(s,high,high)['reasons'])
        with self.assertRaisesRegex(ValueError,'wrong viewport'):cross(s,high[::2,::2],high)
        moved=high.copy();moved[12,33]=[255,255,255,255]
        self.assertEqual(cross(s,high,moved)['rejected_pixels'],1)
        with self.assertRaisesRegex(ValueError,'integer density'):validate(dict(s,screen=[512,290]))

    def test_event_snapshots_are_local_and_fail_closed(self):
        p=self.cases['pong']
        self.assertLess(len(p['capture']),p['frames']//10)
        native=capture_ids(p,[[121,120,'input','x',[]]])
        js=capture_ids(p,[[134,133,'input','x',[]]])
        self.assertEqual(set(native)-set(js),{120,121,122})
        self.assertEqual(set(js)-set(native),{133,134,135})
        for invalid in [dict(seed=2**53),dict(seeded='yes'),dict(render_hz=30),
                        dict(behavior={**p['behavior'],'snapshots':'nearest'})]:
            with self.assertRaises(ValueError):validate(dict(p,**invalid))
        for row in [[1,0,'axis',1,1.5],[0,0,'axis',1,0],[1,0,'button',11,.1]]:
            with self.assertRaises(ValueError):validate(dict(self.cases['analog'],pads=[row]))

    def test_missing_sensor_obligations(self):
        for case in ('passage.fps60','filters','analog','pong'):
            s=self.cases[case]
            sample=dict(s,inputs=[],keys=[],pads=[],signals=[],capture=[])
            with self.assertRaises(ValueError):obligations({**self.cases,case:sample})

    def test_nonempty_suite_and_coverage(self):
        rules=obligations(self.cases)
        self.assertGreaterEqual(len(rules),22)
        fake={**surface(),'Node.uncovered':'methods'}
        with patch('obligations.surface',return_value=fake), self.assertRaisesRegex(ValueError,'without obligation'):
            obligations(self.cases)
        del self.cases['pointer.wide']
        # A deleted matrix row must change the lock even if another variant still exists.
        self.assertNotIn('pointer.wide',self.cases)
        with self.assertRaisesRegex(ValueError,'contract changed'):
            baseline.check_manifest({'contract':baseline.contract(discover(),rules)},self.root,
                                    self.cases,obligations(self.cases))

    def test_project_key_and_signal_evidence(self):
        sample=self.cases['gallery']
        keys=sample['keys']
        for invalid in (keys[:-1],keys[::-1],keys[:1]+keys,keys[1:],
                        [dict(keys[0],frame=0),*keys[1:]]):
            with self.assertRaisesRegex(ValueError,'keyboard input'):
                validate(dict(sample,keys=invalid))
        with self.assertRaisesRegex(ValueError,'no inputs'):
            obligations({**self.cases,'gallery':dict(sample,keys=[])})
        with self.assertRaisesRegex(ValueError,'unknown root scope'):
            validate(dict(sample,scope='window'))
        relay=self.cases['reentry.uneven']
        with self.assertRaisesRegex(ValueError,'unobserved signal'):
            validate(dict(relay,signals=[]))

    def test_multiple_waves_of_the_same_signal_are_not_interchangeable(self):
        # Repeated signals with identical names must preserve the arguments of
        # each occurrence. A matching last state cannot mask a lost callback.
        spec=self.cases['reentry.fps60']
        values=dict.fromkeys(spec['watch'])
        save(self.root/'frames.json',[[i,i,values] for i in range(1,9)])
        save(self.root/'timeline.json',dict(present_ms=list(range(1,9)),inputs=[]))
        rows=[[i,i,'process','Session:notice',[j,n]]
              for i,j,n in [(1,1,5),(1,1,10),(4,4,1),(7,1,15),(7,1,20),(7,4,2)]]
        save(self.root/'events.json',rows)
        a=anchors(spec,self.root)
        self.assertEqual(a['west_again']['args'],[1,15])
        self.assertEqual(a['back']['args'],[4,2])
        for broken in (rows[1:],rows+[rows[-1]]):
            save(self.root/'events.json',broken)
            with self.assertRaisesRegex(ValueError,'event order or count'):
                anchors(spec,self.root)

    def test_evidence_required(self):
        for key in ('fields','events','members'):
            rules=read(HERE/'requirements.json')
            rules['tree.enter_ready_exit'][key]='missing'
            with self.assertRaises(ValueError):obligations(self.cases,rules)
        for bad in ({'capture':[]},{'capture':[28,28]},{'capture':[1000]},{'epsilon':{'beats':10}},
                    {'signals':[['X','ping',0],['X','ping',0]]},{'watch':{}}):
            with self.assertRaises(ValueError):validate(dict(self.cases['switch'],**bad))

    def test_fragmented_events_and_types(self):
        self.assertFalse(equal(True,1))
        self.assertFalse(equal(float('nan'),float('nan')))
        self.assertTrue(equal(0.000001,0,0.00001))
        s=dict(watch={'hit':[]},epsilon={})
        base=dict(events=[[1,1,'physics','R:hit',[1]]],physics=[[1,1,{'hit':1}]],frames=[])
        for bad in (dict(events=[]),dict(events=base['events']*2),dict(physics=[[2,1,{'hit':1}]]),
                    dict(physics=[[1,1,{'hit':0}]]),dict(events=[[1,1,'physics','R:hit',[2]]])):
            self.assertTrue(differences(s,base,{**base,**bad}))

    def test_images_fail_closed(self):
        f=self.root/'black.png'
        Image.new('RGBA',(8,8),(0,0,0,255)).save(f)
        for size in ([8,8],[8,9]):
            with self.assertRaises(ValueError):load_image(f,size)
        with self.assertRaises(FileNotFoundError):load_image(self.root/'missing.png',[8,8])
        image=np.zeros((128,128,4),dtype=np.int16)
        image[:,:,3]=255
        image[45:61,56:72,1]=205
        s=self.cases['textures']
        noise=image.copy()
        noise[:,:,1]+=1
        self.assertFalse(cross(s,image,noise)['reasons'])
        for channel in (1,3):
            bad=image.copy()
            bad[45:61,64,channel]=0
            self.assertEqual(cross(s,image,bad)['rejected_pixels'],16)
        with self.assertRaises(ValueError):cross(s,image,image[1:])

    def test_target_pick_requires_preceding_rendered_evidence(self):
        s=dict(self.cases['aim.wide'])
        entry=s['inputs'][0]
        s['inputs']=[entry]
        data=np.full((288,640,4),[16,24,32,255],dtype=np.uint8)
        data[144:208,304:432,:3]=s['target']['rgb']
        file=self.root/filename(entry['frame']-1)
        Image.fromarray(data).save(file)
        hit=dict(aim='center',down=True,frame=entry['frame'],box=[304,144,432,208],screen=[368,176])
        verify_picks(s,self.root,dict(picks=[hit]))
        for bad in ([],[hit,hit],[dict(hit,frame=1)],[dict(hit,down=1)],
                    [dict(hit,box=[304,144,433,208])],[dict(hit,screen=[369,176])]):
            with self.assertRaises(ValueError):verify_picks(s,self.root,dict(picks=bad))
        # A mutually consistent replacement coordinate in both logs still
        # fails if it is not the center of the visible rectangle.
        for aim in ('center','bar'):
            s['inputs']=[dict(entry,screen=[370,176],aim=aim)]
            with self.assertRaises(ValueError):
                verify_picks(s,self.root,dict(picks=[dict(hit,screen=[370,176],aim=aim)]))
        s['inputs']=[entry]
        data[165,350,3]=0
        Image.fromarray(data).save(file)
        with self.assertRaisesRegex(ValueError,'shape'):verify_picks(s,self.root,dict(picks=[hit]))

    def test_aim_contract_rejects_missing_or_malformed_inputs(self):
        for invalid in [dict(dpr=0),dict(dpr=True),dict(dpr=float('nan')),dict(aspect='expand'),
                        dict(target=dict(rgb=[0,1,2],tolerance=11,size=[32,32]))]:
            with self.assertRaises(ValueError):validate(dict(self.cases['aim.wide'],**invalid))
        for wrong in [dict(aim='unknown'),dict(frame=1),dict(logical=[float('nan'),0])]:
            s=copy.deepcopy(self.cases['aim.wide'])
            s['inputs'][0].update(wrong)
            with self.assertRaises(ValueError):validate(s)
        rules=read(HERE/'requirements.json')
        rules['viewport.external_target']['picks']='not_tested'
        with self.assertRaisesRegex(ValueError,'unplanned'):obligations(self.cases,rules)

    def test_nonuniform_and_fractional_projection_keep_physical_bounds(self):
        source=np.full((4,8,4),[16,24,32,255],dtype=np.int16)
        source[0:4,0:4,:3]=[120,80,40]
        for screen,dpr,aspect,box in [([16,8],1.5,'keep',[0,0,12,12]),
                                      ([12,8],1,'keep',[0,1,6,7]),
                                      ([16,12],1,'ignore',[0,0,8,12])]:
            spec=dict(size=[8,4],screen=screen,dpr=dpr,aspect=aspect,compare=dict(kind='texture'))
            dst=np.full((int(screen[1]*dpr),int(screen[0]*dpr),4),[16,24,32,255],dtype=np.int16)
            l,t,r,b=box
            dst[t:b,l:r,:3]=[120,80,40]
            self.assertFalse(cross(spec,source,dst)['reasons'])
            dst[t,r,:3]=[120,80,40]
            self.assertIn('texture',cross(spec,source,dst)['reasons'])
            if t:
                dst[0,1,:3]=[0,0,0]
                self.assertIn('letterbox',cross(spec,source,dst)['reasons'])

    def test_same_backend_detects_subthreshold_drift(self):
        from images import same_backend
        base=self.root/'a';current=self.root/'b'
        for ix,p in enumerate((base,current)):
            p.mkdir()
            image=Image.new('RGBA',(128,128),(0,0,0,255))
            image.putpixel((1,1),(127+ix,100,100,255))
            image.save(p/filename(1))
        self.assertEqual(same_backend(self.cases['textures'],base,current),[1])

    def test_event_time_alignment(self):
        # Identical behavior at different timestamps and with unrelated local frame numbers.
        ref=self.root/'ref';actual=self.root/'actual'
        s={'watch':{'x':[]},'epsilon':{},'behavior':{
            'sequence':[{'id':'start','input':'down'},
                        {'id':'hit','signal':'A:hit','args':[7],'image':False,'fields':{'x':5},
                         'after':'start','drift_ms':25,'budget_ms':75}],
            'invariants':[{'from':'start','until':'hit','field':'x','monotonic':'up'}]}}
        def make(dest,values,ms,args=[7]):
            dest.mkdir(exist_ok=True)
            n=len(values)
            save(dest/'frames.json',[[i,i,{'x':x}] for i,x in enumerate(values,1)])
            save(dest/'timeline.json',dict(present_ms=ms,inputs=[dict(frame=1,at_ms=0,down=True)]))
            save(dest/'events.json',[[n,n,'physics','A:hit',args]])
        make(ref,[0,3,5],[17,33,50])
        make(actual,[0,1,2,3,4,5],[8,17,26,38,45,58])
        run=lambda:compare_behavior(s,ref,actual,self.root/'diff')
        self.assertTrue(run()['passed'])
        make(actual,[0,3,5],[40,85,150])
        self.assertEqual(run()['errors'][0]['kind'],'latency')
        make(actual,[0,3,5],[17,33,50],[6])
        self.assertEqual(run()['errors'][0]['kind'],'target')
        make(actual,[0,4,1,5],[14,24,35,52])
        self.assertEqual(run()['errors'][0]['kind'],'invariant')
        make(actual,[0,3,5],[14,44,33])
        with self.assertRaises(ValueError):run()
        make(actual,[0,3,5],[17,33,50])
        for events in [[],read(actual/'events.json')*2]:
            save(actual/'events.json',events)
            with self.assertRaises(ValueError):run()

    def test_track_uses_local_time_and_checks_between_anchors(self):
        # 4 and 7 local presentations of one movement, three different intermediate poses.
        ref=self.root/'ref';now=self.root/'now'
        s=dict(watch={'x':[],'y':[]},size=[32,16],screen=[32,16],dpr=1,epsilon={},
            behavior={'sequence':[{'id':'hold','input':'down','before':True},
                       {'id':'move','signal':'A:moved'},{'id':'end','signal':'A:done'}],
                'tracks':[dict(id='body',axis_fields=['x','y'],region=[0,0,32,16],
                          starts='move',tolerance_px=0.5,**{'from':'hold','until':'end'})]})
        def render(where,poses):
            where.mkdir(exist_ok=True)
            n=len(poses)
            save(where/'frames.json',[[i,i,{'x':x,'y':8}] for i,x in enumerate(poses,1)])
            save(where/'events.json',[[2,2,'physics','A:moved',[]],[n,n,'physics','A:done',[]]])
            save(where/'timeline.json',dict(present_ms=[(1+i)*100/n for i in range(n)],
                                              inputs=[dict(frame=2,at_ms=100/n,down=True)]))
            for i,x in enumerate(poses,1):
                img=Image.new('RGBA',(32,16),(0,0,0,255))
                img.paste((10,200,20,255),(x-2,6,x+2,10))
                img.save(where/filename(i))
        render(ref,[4,12,20,28])
        render(now,[4,8,12,16,20,24,28])
        run=lambda:compare_behavior(s,ref,now,self.root/'diff')
        self.assertTrue(run()['passed'])
        # A local presentation uses a stale image only once. Endpoints still match.
        stale=now/filename(4)
        stale.write_bytes((now/filename(3)).read_bytes())
        result=run()
        self.assertFalse(result['passed'])
        self.assertEqual(result['errors'][0]['kind'],'visual-state')
        self.assertEqual(result['errors'][0]['frame'],4)
        stale.unlink()
        with self.assertRaises(FileNotFoundError):run()

    def test_event_session_requires_complete_ordered_samples(self):
        s={'watch':{'x':[]},'behavior':{'sequence':[{'id':'start','input':'down'},
                                                       {'id':'end','signal':'Q:hit'}]}}
        a=[[1,0,{'x':2}],[2,1,{'x':3}]]
        t=dict(present_ms=[25,50],inputs=[dict(frame=1,down=True,at_ms=5)])
        e=[[2,1,'physics','Q:hit',[]]]
        def check(frames=a,timeline=t,events=e):
            for name,value in [('frames',frames),('events',events),('timeline',timeline)]:
                # External producers can send nonfinite JSON tokens. Exercise the
                # reader directly instead of failing in our own strict writer.
                (self.root/(name+'.json')).write_text(json.dumps(value),'utf8')
            return anchors(s,self.root)
        self.assertEqual(check()['end']['frame'],2)
        for bad in (dict(frames=[[1,2,{'x':2}],a[1]]),dict(frames=[[1,0,{'x':None}], [2,1,{'x':float('nan')}]]),
                    dict(timeline=dict(t,inputs=[dict(t['inputs'][0],down='false')])),
                    dict(events=[[2,3,'physics','Q:hit',[]]])):
            with self.assertRaises(ValueError):check(**bad)

    def test_state_transitions_without_signals(self):
        s=dict(watch={'state':[]},behavior={'sequence':[{'id':'open','change':'state'}]})
        save(self.root/'events.json',[])
        save(self.root/'timeline.json',dict(present_ms=[13,25,47],inputs=[]))
        save(self.root/'frames.json',[[1,1,{'state':False}],[2,1,{'state':False}],[3,2,{'state':True}]])
        self.assertEqual(anchors(s,self.root)['open']['frame'],3)

    def test_missing_capture_cannot_pass(self):
        s=self.cases['textures']
        save(self.root/'environment.json',dict(driver='canvas2d',dpr=1,screen=[128,128]))
        save(self.root/'physics.json',[])
        save(self.root/'frames.json',[[1,0,{k:0 for k in s['watch']}]])
        save(self.root/'events.json',[])
        with self.assertRaisesRegex(ValueError,'missing or extra image'):load_trace(s,self.root)

    def test_accept_verify_then_detect_tamper(self):
        cases={'textures':self.cases['textures']}
        candidate=self.root/'candidate'
        rules={}
        for source in ('official','js'):
            folder=candidate/'data'/'textures'/source
            for name in ('frames','physics','events','environment'):
                save(folder/(name+'.json'),[[1,1,'physics','Clock:hit',[]]])
            if source=='official':
                with self.assertRaisesRegex(ValueError,'missing or unexpected'):
                    baseline.manifest(candidate/'data',cases,rules)
            Image.new('RGBA',(128,128),(1,2,3,255)).save(folder/filename(1))
        record=baseline.manifest(candidate/'data',cases,rules)
        pin=baseline.fingerprint(record)
        save(candidate/'candidate.json',record)
        save(candidate/'summary.json',dict(command='record',candidate=pin,cases={'textures':{'passed':True}},failures={},passed=True))
        # Substitute a private storage location. The real lock must never be touched by unit tests.
        with patch.object(baseline,'LOCK',self.root/'baseline.lock.json'), \
                patch.object(baseline,'GOLDEN',self.root/'golden'),patch.dict('os.environ',{'CI':''}):
            folder=baseline.promote(candidate,cases,rules,pin)
            self.assertEqual(baseline.current(cases,rules),folder)
            # Promotion is idempotent. Tampering afterwards must fail, including
            # a re-promotion attempt for the same ID.
            self.assertEqual(baseline.promote(candidate,cases,rules,pin),folder)
            save(folder/'textures/js/events.json',[])
            with self.assertRaisesRegex(ValueError,'missing or modified'):
                baseline.current(cases,rules)
            with self.assertRaisesRegex(ValueError,'missing or modified'):
                baseline.promote(candidate,cases,rules,pin)

    def test_unreviewed_candidate_cannot_replace_lock(self):
        save(self.root/'candidate.json',{'files':{}})
        with patch.dict('os.environ',{'CI':'true'}),self.assertRaisesRegex(ValueError,'explicit'):
            baseline.promote(self.root,self.cases,{},'incorrect')
        with patch.dict('os.environ',{'CI':''}),self.assertRaisesRegex(ValueError,'digest mismatch'):
            baseline.promote(self.root,self.cases,{},'incorrect')

if __name__=='__main__':
    unittest.main(verbosity=2)
