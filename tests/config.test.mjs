import {execFileSync} from 'node:child_process'
import {test} from 'node:test'

test('CLI options, browser metadata and workbench config transactions', () => {
  execFileSync('python', ['-X', 'utf8', 'tests/config_regression.py'], {cwd: new URL('../', import.meta.url)})
})
