import assert from 'node:assert/strict'
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'

const [moduleFile,specFile,outFile]=process.argv.slice(2)
const api=await import(pathToFileURL(moduleFile))
const stage=api.instantiateScene()
const room=api.entryNode(stage)
api.createGame(stage)
const g=room.grid
const Cell=g.region.position.constructor,Rect=g.region.constructor,Vec=g.cell_size.constructor
const point=v=>[v.x,v.y]
const index=([x,y])=>new Cell(x,y)
const rect=([x,y,w,h])=>new Rect(new Cell(x,y),new Cell(w,h))
const fixture=[room.length,point(room.origin),point(room.first),room.found,room.fresh(),g.is_point_solid(new Cell(2,1)),
  g.get_point_weight_scale(new Cell(3,1))]
room.open_gate()
fixture.push(g.is_point_solid(new Cell(2,1)))
const other=api.instantiateScene()
api.createGame(other)
const distinct=api.entryNode(other).grid
assert.notEqual(distinct,g)
assert.equal(distinct.is_point_solid(new Cell(2,1)),true)

const cases=[]
for(const spec of JSON.parse(fs.readFileSync(specFile,'utf8'))){
  g.clear()
  g.region=rect(spec.region)
  g.cell_size=new Vec(...spec.cell)
  g.offset=new Vec(...spec.offset)
  g.cell_shape=spec.shape
  g.diagonal_mode=spec.mode
  g.default_compute_heuristic=spec.compute
  g.default_estimate_heuristic=spec.estimate
  const dirty=[g.is_dirty()]
  g.update()
  dirty.push(g.is_dirty())
  for(const row of spec.solid)g.fill_solid_region(rect(row),row[4])
  for(const row of spec.weights)g.fill_weight_scale_region(rect(row),row[4])
  g.update()
  const cells=spec.probes.map(raw=>{
    const p=index(raw)
    const state=[g.is_in_boundsv(p),g.is_in_bounds(p.x,p.y)]
    if(state[0])state.push(g.is_point_solid(p),g.get_point_weight_scale(p),point(g.get_point_position(p)))
    return state
  })
  const paths=spec.queries.map(([x,y,u,v,partial])=>{
    const start=new Cell(x,y),end=new Cell(u,v)
    return [g.get_id_path(start,end,partial).map(point),g.get_point_path(start,end,partial).map(point)]
  })
  cases.push({name:spec.name,dirty,cells,paths})
}
fs.writeFileSync(outFile,JSON.stringify({fixture,cases})+'\n')
