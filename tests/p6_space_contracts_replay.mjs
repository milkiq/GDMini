import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const [file,out]=process.argv.slice(2)
const api=await import(pathToFileURL(file).href)
const stage=api.instantiateScene(),scene=api.entryNode(stage)
const rail=scene.get_node('Rail'),mount=rail.get_node('Mount')
const snapshot=()=>[mount.count,mount.center.x,mount.center.y,mount.view_scale,mount.relative.x,mount.relative.y,
  mount.writes,mount.reads,mount.authored,mount.reads,
  mount.unchecked('..')===rail,mount.unchecked('/root')===stage,
  mount.unchecked_else('/root/Arena/Rail')===null,mount.unchecked_other('..','/root/Arena')===scene]
api.createGame(stage)
const rows=[snapshot()]
mount.authored=9
mount.sample()
rows.push(snapshot())
rail.remove_child(mount)
rail.add_child(mount)
rows.push(snapshot())
writeFileSync(out,JSON.stringify(rows)+'\n')
// A custom host can bypass script static analysis. Every selected arm must
// re-check the original predicate, including calls prior to _enter_tree.
assert.throws(()=>mount._spatial,/PROFILE_FIELD/)
assert.throws(()=>{mount._spatial=1},/PROFILE_FIELD/)
assert.throws(()=>{mount.spare=1},/PROFILE_ACCESSOR/)
assert.equal(mount.find_rail('..'),rail)
assert.equal(mount.find_rail('/root/Arena/Rail'),rail)
assert.equal(mount.find_rail('../Missing'),null)
for(const path of ['/external','res://asset.tres','../Rail:position','%']){
  assert.throws(()=>mount.find_rail(path),TypeError)
  assert.throws(()=>mount.unchecked(path),TypeError)
  assert.throws(()=>mount.unchecked_else(path),TypeError)
  assert.throws(()=>mount.unchecked_other('..',path),TypeError)
}
mount._flat=false
assert.throws(()=>mount.sample(),/PROFILE_GUARD/)
mount._flat=true
mount._anchor=rail
assert.throws(()=>mount.sample(),/PROFILE_GUARD/)
mount._anchor=null
rail.remove_child(mount)
assert.throws(()=>scene.add_child(mount),/PROFILE_GUARD/)
