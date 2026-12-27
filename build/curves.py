"""Read-only authored knots; sample at script time or during 2D rendering."""
import math
from source import check


def numbers(v,n):
    return isinstance(v,list) and len(v)==n and all(type(x) in (int,float) and math.isfinite(x) for x in v)


def validate(path,spec,raw,reg):
    kind=spec['kind']
    points=spec.get('points')
    count={'Curve':6,'Gradient':5,'Curve2D':2}[kind]
    check(isinstance(points,list) and all(numbers(row,count) for row in points),'CURVE_DATA',path,kind)
    if kind!='Curve2D':
        check(all(a[0]<=b[0] for a,b in zip(points,points[1:])),'CURVE_ORDER',path,kind)
    if kind=='Curve':
        d=spec.get('domain')
        check(numbers(d,5) and d[0]<d[1] and d[2]<=d[3] and type(d[4]) is int and 1<=d[4]<=1000 and
              all(p[4] in (0,1) and p[5] in (0,1) for p in points),'CURVE_DOMAIN',path,kind)
    elif kind=='Gradient':
        s=spec.get('settings')
        check(numbers(s,2) and s[0] in (0,1,2) and s[1] in (0,1,2),'GRADIENT_MODE',path,kind,'expected sRGB, linear sRGB or Oklab')
    else:
        s=spec.get('settings')
        check(numbers(s,3) and s[0]>=0 and s[1]>0 and type(s[2]) is int and s[2]>=0,'CURVE_BAKE',path,kind)
        knots=spec.get('knots')
        check(isinstance(knots,list) and len(knots)==s[2] and all(numbers(k,6) for k in knots),'CURVE_KNOTS',path,kind)


def factory(path,spec,imp,q):
    data='packages.data('+q(spec['points_asset'])+')' if 'points_asset' in spec else q(spec['points'])
    settings=spec.get('domain',spec.get('settings',[]))
    args=[q(path),data,*map(q,settings)]
    if spec['kind']=='Curve2D':
        args.append('packages.data('+q(spec['knots_asset'])+')' if 'knots_asset' in spec else q(spec['knots']))
    return 'new '+imp(spec['kind'])+'('+','.join(args)+')'
