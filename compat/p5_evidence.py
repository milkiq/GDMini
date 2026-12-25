"""Summarize P5 contract/behavior evidence without equating API names with behavior."""
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from suite import HOME, HERE, PIN, read, save, require, sha
from p5_reference import INDEX, inspect, verify
from p5_ci import SUITES, plan
from p5_manifest import manifest
from p5_inputs import inputs as test_inputs

# Inclusive floors. A removed scenario or a host-only partial run is not a pass.
MINIMUM={
    'values':{'states':4,'rejected':4},
    'accessors':{'owners':18,'fields':101,'checks':548,'bindings':174},
    'loops':{'checks':45,'rejected':10},
    'sprites':{'timelines':3,'rejections':14,'visual.runs.canvas2d.shots':30,'visual.runs.webgl2.shots':30},
    'tiles':{'gridCases':15,'buildControls':9,'statistics':5,'changedPixels':10},
    'filter':{'metrics':12},
    'timeline':{'states':36,'events':18,'images.compared':72,'rejected':10},
    'tween':{'states':18,'events':10,'images.compared':34,'rejected':9},
    'layout':{'states':3000},
    'ui':{'states':20,'negative':7,'visual.nativeWindowPairs':18,'visual.screenPairs':9,'visual.labelPairs':36},
    'physics':{'cases.contacts.events':3,'cases.board.events':3,'cases.contacts.rejections':14,'cases.board.rejections':1},
    'pathfinding':{'routes.fields':80,'routes.queries':960,'routes.points':6708,'rejections':10},
    'audio':{'events':14,'buildControls':8,'runtimeControls':11,'browser.packaged.ended':1,'browser.render.ended':1},
    'particles':{'events':15,'controls':14,'maxChannelDifference':30,'phaseDiagnostics':10},
    'materials':{'states':7,'comparisons':42,'rejected':12,'forcedMixFailures':1},
    'route':{'builds':5,'events.events':15,'events.visits':27,'events.referenceRuns':4,
             'visual.runs.canvas2d.shots':7,'visual.runs.webgl2.shots':7},
    'distribution':{'targets':2},
    'profiles':{'projects':17,'optional':18,'exclusions':34},
    'library':{'entry_count':1},
}
RESULTS={'tiles','filter','audio','particles'}


def count_fields(key,row):
    metrics={}
    for path,minimum in MINIMUM[key].items():
        value=row
        for field in path.split('.'):
            require(isinstance(value,dict) and field in value,(key,'missing',path))
            value=value[field]
        if isinstance(value,(list,dict)):value=len(value)
        require(type(value) is int and value>=minimum,(key,path,value,minimum))
        metrics[path]=value
    return metrics


def coverage(boundaries,results):
    needed=read(HERE/'p5_requirements.json')
    defs={p.stem:read(p) for p in (HOME/'features/p5').glob('*.json')}
    require(needed.keys()==defs.keys(),'unmapped descriptor')
    available={(s['kind'],s['path']) for s in boundaries['symbols']}
    require(len(available)==boundaries['declaredSymbols'] and boundaries['negativeFixtures']>=8,'boundary data')
    linked={m for p in results['profiles']['projects'].values() for m in p['bindings']}
    linked.update(results['accessors']['bindings'])
    features={m for p in results['profiles']['projects'].values() for m in p['features']}
    additions=[]
    for name,spec in sorted(defs.items()):
        require(needed[name] and all(k in results for k in needed[name]),('missing suite',name))
        require(spec.get('requires_feature',name) in features,('feature never linked',name))
        for owner,desc in spec['types'].items():
            for k,kind in [('methods','method'),('virtuals','hook'),('properties','field'),('readonly','field'),('signals','signal')]:
                for field in desc.get(k,'').split():
                    symbol=owner+'.'+field
                    require((kind,symbol) in available,('unbound',kind,symbol))
                    additions.append(dict(feature=name,kind=kind,symbol=symbol,groups=needed[name],
                        direct_method_binding=kind=='method' and symbol in linked))
    return dict(declarations=len(available),new_members=len(additions),mapped_descriptors=len(defs),
                methods=sum(a['kind']=='method' for a in additions),
                directly_linked_methods=sum(a['direct_method_binding'] for a in additions),
                scope='Direct links from fixture scripts only. Group assignment does not prove individual behavior.',
                groups=needed,members=additions)


def collect(out):
    inputs=read(out/'inputs.json')
    require(inputs['editor']==PIN['editor_version'] and set(MINIMUM)==set(SUITES),'incomplete plan or wrong editor')
    require(inputs['fixtures']==test_inputs(),'Test inputs changed since the run')
    require(inputs['jobs']==[k for k,_,_ in plan(out,inputs['live'])],'unexpected job selection')
    sdk=inputs['sdk']; reports={}; index={}; totals={}
    def document(path):
        data=(out/path).read_bytes()
        index[path]=sha(data)
        return read(out/path)
    for key in SUITES:
        row=document(key+('/result.json' if key in RESULTS else '/summary.json'))
        if key not in RESULTS|{'library'}:
            require(row['status'] in ('pass','passed'),(key,'missing full visual or test failure'))
        for field in ('stock','reference','official','godot'):
            if field in row:require(row[field]==PIN['editor_version'],(key,'editor',row[field]))
        if 'sdk' in row:require(row['sdk']==sdk,(key,'mixed SDK'))
        totals[key]=count_fields(key,row)
        reports[key]=row
    require(document('accessors/diff.json')=={},'native property mismatch')
    require(reports['sprites']['visual']['differentPixels']==0 and
            max(reports['ui']['visual']['differences'].values())<=1,'sprite or UI regression')
    require(reports['pathfinding']['routes']['differentRoutes']==0,'path regression')
    require(reports['route']['events']['deliveryTicks']==252,'fixed-physics delivery time changed')
    require(reports['materials']['nativeWindow'] and max(reports['materials']['maxRGBA'])<=1 and
            reports['materials']['maxRGBA'][-1]==0,'material pixels')
    require(max(reports['particles']['maxChannelDifference'].values())<=1,'particle pixels')
    for k in ('timeline','tween'):
        require(reports[k]['images']['max_delta']<=1 and reports[k]['images']['threshold']==1,(k,'image budget'))
    visuals={k:inspect(k,out/k,s) for k,s in verify().items()}
    route=reports['distribution']
    require(route['plugin_matches'] and (not inputs['rspuck'] or route['compiler']),'missing packaging checks')
    for target,row in route['targets'].items():
        actual=(out/'distribution'/target/'export.zip').read_bytes()
        require(row['sha256']==sha(actual)==reports['profiles']['projects']['route']['packages'][target+'-webgl2']['sha256']
                and row['zip_bytes']==len(actual),(target,'package mismatch'))
    lib=reports['library']
    require(lib['p5_consumer'] and not lib['runtime_dependencies'] and
            lib['sha256']==sha((out/'library'/lib['package']).read_bytes()),'unverifiable npm consumer')
    gl=document('gl/summary.json')
    require(gl['live_reference'] is inputs['live'],'wrong mode for GL baseline')
    require(gl['scope']=='full' and gl['backend']=='webgl2' and gl['passed'] and gl['sdk']==sdk
            and gl['counts']['profiles']>=59 and gl['counts']['checkpoints']>=308
            and gl['counts']['controls']>=11,'incomplete WebGL run')
    driver=document('webgl.json')
    require(driver['passed'] and driver['restored'] and driver['checks']>=88,'missing context recovery')
    bench=document('bench/summary.json')
    require(bench['passed'] and bench['scope']=='smoke' and bench['pixelChecks']>=24 and
            bench['faultChecks']>=6 and bench['visible']+bench['hidden']==bench['commands'],'benchmark is incomplete')
    bindings=coverage(document('boundaries.json'),reports)
    return dict(version=1,sdk=sdk,editor=inputs['editor'],reference=INDEX,inputs_sha256=sha((out/'inputs.json').read_bytes()),
                reports=index,archive=manifest(out),measured=totals,visuals=visuals,webgl=gl['counts'],surface=bindings,
                compiler_verified=bool(route['compiler']))


def replay(out):
    summary=read(out/'summary.json')
    require(summary['passed'] and summary['evidence_sha256']==sha((out/'evidence.json').read_bytes()),'missing gate')
    original=read(out/'evidence.json')
    require(summary['live_reference'] is read(out/'inputs.json')['live'],'mode mismatch')
    require(original==collect(out) and original['sdk']==summary['sdk'],'summary changed')
    names=[k for k,_,_ in plan(out,summary['live_reference'])]
    require(list(summary['jobs'])==names,'missing jobs')
    for key,job in summary['jobs'].items():
        require(job['passed'] and job['exit']==0 and job['sha256']==sha((out/(key+'.txt')).read_bytes()),key)
    xml=ET.parse(out/'junit.xml').getroot()
    require([c.get('name') for c in xml.findall('testcase')]==names and not xml.findall('.//failure')
            and not xml.findall('.//error'),'JUnit incomplete')
    from p5_gl import replay as replay_gl
    replay_gl(out/'gl')
    subprocess.run(['node',HOME/'tests/p5_bench.cjs',out/'bench','--recheck'],
                   cwd=HOME,check=True,timeout=180)
    print('PASS P5 verified',len(names),'jobs',original['webgl'])


if __name__=='__main__':
    target=Path(sys.argv[1]).resolve()
    result=collect(target)
    save(target/'evidence.json',result)
    print('PASS P5 events',result['visuals'],result['webgl'])
