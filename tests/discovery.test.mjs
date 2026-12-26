import {execFileSync} from 'node:child_process'
import {test} from 'node:test'

test('dynamic discovery, diagnostics, transactional merge and skill installation', () => {
  execFileSync('python', ['-B', '-X', 'utf8', 'tests/discovery_checks.py'], {cwd: new URL('../', import.meta.url)})
})
