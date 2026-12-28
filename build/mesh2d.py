"""Compile portable 2D mesh resources. Reject malformed streams before allocation."""
import math
from source import check

KINDS = ('QuadMesh','PlaneMesh','ArrayMesh')
LIMIT = 1048576


def numbers(row, n):
    return isinstance(row,list) and len(row)==n and all(type(x) in (int,float) and math.isfinite(x) for x in row)


def validate(path,spec,raw,reg):
    kind=spec['kind']
    if kind=='MultiMesh':
        key=spec.get('mesh')
        check((key is None or raw['catalog'].get(key,{}).get('kind') in KINDS)
              and spec['dependencies']==([key] if key else []),'MESH2D_REFERENCE',path,'mesh')
        n,visible=spec.get('count'),spec.get('visible')
        check(type(n) is int and 0<=n<=LIMIT and type(visible) is int and -1<=visible<=n
              and type(spec.get('colors')) is bool and type(spec.get('custom')) is bool,
              'MESH2D_INSTANCES',path,'instance count, visibility or format')
        stride=8+4*spec['colors']+4*spec['custom']
        check(spec.get('buffer')==[] or numbers(spec.get('buffer'),n*stride),
              'MESH2D_BUFFER',path,'2D transform/color/custom data stride')
    elif kind=='ArrayMesh':
        surfaces=spec.get('surfaces')
        check(isinstance(surfaces,list) and len(surfaces)<=256,'MESH2D_SURFACE',path,'surface count')
        for i,s in enumerate(surfaces):
            check(isinstance(s,dict) and all(isinstance(s.get(k),list) for k in ('vertices','uv','colors','indices')),
                  'MESH2D_SURFACE',path,str(i))
            n=len(s['vertices'])
            indices=s['indices']
            check(0<n<=LIMIT and all(numbers(v,3) for v in s['vertices']) and
                  all(len(s[k]) in (0,n) and all(numbers(row,width) for row in s[k]) for k,width in (('uv',2),('colors',4)))
                  and (len(indices) or n)%3==0 and len(indices)<=6*LIMIT and
                  all(type(j) is int and 0<=j<n for j in indices),'MESH2D_SURFACE',path,str(i))
    else:
        div=spec.get('divisions')
        check(numbers(spec.get('size'),2) and numbers(spec.get('center'),3) and numbers(div,2)
              and all(type(x) is int and x>=0 for x in div) and (div[0]+2)*(div[1]+2)<=LIMIT
              and type(spec.get('orientation')) is int and spec['orientation'] in (0,1,2)
              and type(spec.get('flip')) is bool,'MESH2D_PLANE',path,'size, orientation or subdivisions')


def factory(path,spec,imp,q):
    kind=spec['kind']
    values={k:v for k,v in spec.items() if k not in ('dependencies','kind','mesh')}
    mesh=',resources.load('+q(spec['mesh'])+')' if spec.get('mesh') else ''
    return 'new '+imp(kind)+'('+q(path)+','+q(values)+mesh+')'
