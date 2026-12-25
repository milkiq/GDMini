import {build} from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const home=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const result=await build({
  absWorkingDir:home,write:false,platform:'browser',format:'iife',bundle:true,
  define:{GDMINI_TOUCH:'true'},target:'es2020',
  stdin:{resolveDir:home,contents:[
    "import {boot} from '@gdmini/engine2d'",
    "import {createGame} from './examples/handwritten.mjs'",
    "import {host} from './hosts/browser.mjs'",
    "boot(host({width:400,height:220,background:{v:[.05,.12,.16,1]}}),[],createGame)"
  ].join('\n')}
})
let template=fs.readFileSync(path.join(home,'hosts/index.html'),'utf8')
let app=template.replace('<script src="game.js"></script>',()=>'<script>'+result.outputFiles[0].text+'</script>')
fs.writeFileSync(path.join(home,'examples/handwritten.html'),app)
