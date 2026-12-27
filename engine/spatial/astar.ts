import {Vector3} from '../value.js'
import {AStarGraph,AStar2D} from '../astar-graph.js'
import {AStarGrid2D} from '../astar-grid.js'
import {dot,minus,plus,times,length} from './math.js'
import {Dictionary} from './containers.js'

export class SpatialGrid extends AStarGrid2D {
  readonly $kind='AStarGrid2D'
  override get_point_data_in_region(region:Parameters<AStarGrid2D['get_point_data_in_region']>[0]):any[]{
    return super.get_point_data_in_region(region).map(row=>new Dictionary([...row].flat()))
  }
}

export class SpatialGraph extends AStar2D {
  readonly $kind='AStar2D'
}

export class AStar3D extends AStarGraph<Vector3> {
  readonly $kind='AStar3D'
  constructor(){
    super({
      vectorTag:36,zero:()=>new Vector3(),
      distance:(p,q)=>length(minus(p,q)),
      squared:(p,q)=>{const delta=minus(p,q);return dot(delta,delta)},
      project:(p,a,b)=>{
        const edge=minus(b,a),d=dot(edge,edge)
        const t=d?Math.fround(dot(minus(p,a),edge)/d):0
        return t<=0?a:t>=1?b:plus(a,times(edge,t))
      }
    })
  }
}
