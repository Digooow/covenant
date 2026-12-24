import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { treeKillCommand } from './local-apps.mjs';

describe('local-apps', () => {
  it('derruba a árvore inteira no Windows com taskkill /T', () => {
    assert.deepEqual(treeKillCommand(4242, 'win32'), {
      command: 'taskkill',
      args: ['/pid', '4242', '/T', '/F'],
    });
  });

  it('usa o grupo de processos fora do Windows', () => {
    assert.equal(treeKillCommand(4242, 'linux'), null);
  });
});
