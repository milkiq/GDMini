// generated.test.mjs is a consumer of the real exports produced by verify.py.
import {spawnSync} from 'node:child_process'
import {readdirSync} from 'node:fs'
const dir=new URL('./',import.meta.url)
const files=readdirSync(dir).filter(f=>/\.test\.[cm]js$/.test(f)&&f!=='generated.test.mjs').sort()
if(!files.includes('engine.test.mjs')||!files.includes('timeline.test.mjs'))throw Error('Missing unit suite')
const result=spawnSync(process.execPath,['--test',...files.map(f=>'tests/'+f)],{cwd:new URL('../',dir),stdio:'inherit'})
if(result.error)throw result.error
process.exitCode=result.status??1
