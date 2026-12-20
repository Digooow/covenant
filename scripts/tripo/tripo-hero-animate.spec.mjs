import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  HERO_ANIMATION_PLAN,
  buildRetargetBody,
  buildRigBody,
  estimateHeroCredits,
  runHeroAnimation,
} from './tripo-hero-animate.mjs';

function heroClient(calls) {
  return {
    uploadFile: (file) => {
      calls.push(['upload', path.basename(file)]);
      return Promise.resolve('token-modelo');
    },
    createTask: (route, body) => {
      calls.push(['create', route, body.input]);
      return Promise.resolve(`task-${route.split('/').pop()}`);
    },
    getTask: (taskId) =>
      Promise.resolve({
        status: 'success',
        credits_consumed: 10,
        output: { model_url: `https://cdn.example/${taskId}.glb` },
      }),
    download: (url, dest) => {
      calls.push(['download', url]);
      fs.writeFileSync(dest, 'glb');
      return Promise.resolve();
    },
  };
}

describe('tripo-hero-animate', () => {
  it('pede rig v3.0 bípede e os presets de passos tocando no lugar', () => {
    assert.deepEqual(buildRigBody('tok'), {
      input: 'tok',
      model: 'v3.0-20260909',
      rig_type: 'biped',
      spec: 'tripo',
      out_format: 'glb',
    });
    const retarget = buildRetargetBody('rig-1');
    assert.equal(retarget.input, 'rig-1');
    assert.equal(retarget.animate_in_place, true);
    assert.ok(retarget.animations.length <= 5);
    assert.ok(retarget.animations.includes('preset:run'));
    assert.equal(estimateHeroCredits(), 75);
    assert.ok(estimateHeroCredits() <= HERO_ANIMATION_PLAN.defaultCap);
  });

  it('gera uma vez e reaproveita o registro sem criar tarefas novas', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tripo-hero-'));
    const modelPath = path.join(dir, 'heroi.glb');
    fs.writeFileSync(modelPath, 'glb');
    const options = {
      ledgerPath: path.join(dir, 'registro.json'),
      intervalMs: 0,
      timeoutMs: 1000,
      sleep: () => Promise.resolve(),
    };
    const calls = [];
    const first = await runHeroAnimation(heroClient(calls), modelPath, options);
    assert.deepEqual(
      calls.filter(([kind]) => kind !== 'download'),
      [
        ['upload', 'heroi.glb'],
        ['create', '/animations/rig', 'token-modelo'],
        ['create', '/animations/retarget', 'task-rig'],
      ],
    );
    assert.equal(first.ledger.retarget.creditos, 10);
    const again = [];
    await runHeroAnimation(heroClient(again), modelPath, options);
    assert.deepEqual(
      again.map(([kind]) => kind),
      ['download'],
    );
  });
});
