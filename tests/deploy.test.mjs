import {execFileSync} from 'node:child_process'
import test from 'node:test'

test('CLI deployment guards and rollback', () => {
  execFileSync('python', ['-X', 'utf8', 'tests/deploy.py', '-v'], {
    cwd: new URL('../', import.meta.url),
    stdio: 'inherit'
  })
})
