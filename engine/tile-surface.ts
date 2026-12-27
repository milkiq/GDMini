import {Vector2} from './value.js'
import type {Affine} from './ports.js'

export type TileSurface={
  origin:Vector2
  linear:Vector2
  angular:number
  oneWay:boolean
  margin:number
}

export type WorldSurface=TileSurface&{direction:Vector2}

// TileSet stores per-layer velocity in world axes. The pivot is the center
// of cell (0,0) in its physics quadrant, not the individual polygon center.
// Cell flip flags transform its vertices but leave the local +Y axis intact.
export function worldSurface(surface:TileSurface,m:Affine):WorldSurface{
  const [a,b,c,d,x,y]=m,{origin:p}=surface
  return {...surface,origin:new Vector2(a*p.x+c*p.y+x,b*p.x+d*p.y+y),
    direction:new Vector2(c,d).normalized()}
}

export function surfaceVelocity(surface:WorldSurface,p:Vector2){
  const {linear,angular,origin}=surface
  if(!angular)return linear
  return new Vector2(linear.x-angular*(p.y-origin.y),linear.y+angular*(p.x-origin.x))
}
