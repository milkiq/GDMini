import {execFileSync} from 'node:child_process'
import test from 'node:test'

test('plugin packaging, Recorder provenance and toolchain smoke guards', () => {
  execFileSync('python', ['-B', '-X', 'utf8', 'tests/toolchain_guards.py'], {
    cwd: new URL('../', import.meta.url), stdio: 'inherit'
  })
})
