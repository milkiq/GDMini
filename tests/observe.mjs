import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const [entry,file]=process.argv.slice(2)
const {createGame}=await import(pathToFileURL(entry).href)
const {ticks,checks}=JSON.parse(readFileSync(file,'utf8'))
const game=createGame()
for(let i=0;i<ticks;i++)game.tree.physicsStep()
const values=checks.map(q=>q.key.split('.').reduce((ref,k)=>ref[k],game.tree.root.get_node(q.node)))
if(!values.every(Number.isFinite))throw Error('Missing or non-numeric observation')
console.log(JSON.stringify(values))
