// generated.test.mjs is a consumer of the real exports produced by verify.py.
import {spawnSync} from 'node:child_process'
import {readdirSync} from 'node:fs'
const dir=new URL('./',import.meta.url)
const separate=new Set(['generated.test.mjs'])
// The full P6 runner also invokes p6_space_ci.py, which owns this host comparison.
if(process.argv.includes('--p6'))separate.add('p6_aim.test.mjs')
const files=readdirSync(dir).filter(f=>/\.test\.[cm]js$/.test(f)&&!separate.has(f)).sort()
for(const name of ['engine.test.mjs','timeline.test.mjs','p5_bench.test.cjs'])
  if(!files.includes(name))throw Error('Missing unit suite '+name)
const result=spawnSync(process.execPath,['--test',...files.map(f=>'tests/'+f)],{cwd:new URL('../',dir),stdio:'inherit'})
if(result.error)throw result.error
process.exitCode=result.status??1
