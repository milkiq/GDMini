import test from 'node:test'
import {execFileSync} from 'node:child_process'

test('audio delivery respects explicit policy, timing and package manifests',()=>{
  execFileSync('python',['-X','utf8','tests/audio_delivery.py'],{
    cwd:new URL('../',import.meta.url),stdio:'inherit'
  })
})
