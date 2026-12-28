import type {GridMap} from './grid-map.js'
import {RID,type Transform3D} from './math.js'

// Grid cells own distinct region RIDs, but all report the GridMap node as
// their owner. Nothing is registered for a visual-only mesh or a detached grid.
export function watchNavigationGrid(grid:GridMap){
  const server=grid.$world.navigation!
  let cells=new Map<number,RID>(),version='',pose:Transform3D|undefined,map:RID|undefined
  const empty=new RID()
  let override=empty
  grid.get_navigation_map=()=>override.is_valid()?override:grid.get_world_3d()?.navigation_map??empty
  grid.set_navigation_map=id=>{
    // An empty override detaches the existing cells. The getter and a
    // subsequent cell rebuild still fall back to the World3D map.
    map=override=id
    for(const rid of cells.values())server.region_set_map(rid,id)
  }
  function clear(){
    for(const rid of cells.values())server.free_rid(rid)
    cells.clear()
    version=''
  }
  function refresh(){
    const lib=grid.mesh_library
    if(!grid.bake_navigation||!lib){if(version)clear();return}
    const key=grid.$gridVersion(),next=grid.global_transform
    if(version===key&&pose?.equals(next))return
    const target=version===key&&map?map:grid.get_navigation_map()
    const owner=grid.$world.globals.$ids.remember(grid),current=new Map<number,RID>()
    for(const [cell,code] of grid.$cells){
      const item=code&65535,mesh=lib.get_item_navigation_mesh(item)
      if(!mesh)continue
      const rid=cells.get(cell)??server.region_create()
      current.set(cell,rid)
      if(!cells.has(cell)||key!==version){
        server.region_set_owner_id(rid,owner)
        server.region_set_navigation_layers(rid,lib.get_item_navigation_layers(item))
        server.region_set_navigation_mesh(rid,mesh)
      }
      server.region_set_transform(rid,next.compose(grid.$poseForCell(cell,lib.get_item_navigation_mesh_transform(item))))
      server.region_set_map(rid,target)
    }
    for(const [cell,id] of cells)if(!current.has(cell))server.free_rid(id)
    cells=current;version=key;pose=next;map=target
  }
  grid.tree_entered.connect(()=>server.$sources.add(refresh))
  grid.tree_exiting.connect(()=>{server.$sources.delete(refresh);clear()})
}
