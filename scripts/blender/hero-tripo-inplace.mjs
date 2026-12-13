// Converte clipes de animação de um herói GLB do Tripo AI para execução in-place (sem root motion
// horizontal no Hip) e retargeta clipes atléticos (run, sprint, jump) do rig base do kit,
// preservando integralmente a malha Draco e as texturas WebP originais.
// Uso: node scripts/blender/hero-tripo-inplace.mjs <entrada.glb> <saida.glb> [kit_anims.glb]
import path from 'node:path';
import {
  appendFloatAccessor,
  appendQuatAccessor,
  buildParentMap,
  parseGlb,
  qConj,
  qFromAxisAngle,
  qMul,
  qNorm,
  qRot,
  qSlerp,
  readAnimOverridesAtFrame,
  readFloatVec,
  worldPositionsAt,
  worldRotationsAt,
  writeFloatVec,
  writeGlb,
} from './hero-glb-retarget.mjs';

const DEFAULT_KIT_ANIMS = path.resolve(
  import.meta.dirname,
  '..',
  '..',
  'apps',
  'web',
  'public',
  'assets',
  'game',
  'models',
  'kit',
  'chr_kit_animations_base.glb',
);

const BONE_RETARGET_ORDER = [
  ['pelvis', 'Hip'],
  ['spine_01', 'Waist'],
  ['spine_02', 'Spine01'],
  ['spine_03', 'Spine02'],
  ['neck_01', 'NeckTwist01'],
  ['Head', 'Head'],
  ['clavicle_l', 'L_Clavicle'],
  ['upperarm_l', 'L_Upperarm'],
  ['lowerarm_l', 'L_Forearm'],
  ['hand_l', 'L_Hand'],
  ['clavicle_r', 'R_Clavicle'],
  ['upperarm_r', 'R_Upperarm'],
  ['lowerarm_r', 'R_Forearm'],
  ['hand_r', 'R_Hand'],
  ['thigh_l', 'L_Thigh'],
  ['calf_l', 'L_Calf'],
  ['foot_l', 'L_Foot'],
  ['ball_l', 'L_ToeBase'],
  ['thigh_r', 'R_Thigh'],
  ['calf_r', 'R_Calf'],
  ['foot_r', 'R_Foot'],
  ['ball_r', 'R_ToeBase'],
];

const RETARGET_CLIPS = ['run', 'sprint', 'jump'];

function stripHorizontalMotion(pointsArm, times) {
  const n = pointsArm.length;
  const spanT = Math.max(times[n - 1] - times[0], 1e-6);
  const driftX = pointsArm[n - 1][0] - pointsArm[0][0];
  const driftZ = pointsArm[n - 1][2] - pointsArm[0][2];
  const detrended = pointsArm.map((p, i) => {
    const u = (times[i] - times[0]) / spanT;
    return [p[0] - u * driftX, p[1], p[2] - u * driftZ];
  });
  const meanX = detrended.reduce((acc, p) => acc + p[0], 0) / n;
  const meanZ = detrended.reduce((acc, p) => acc + p[2], 0) / n;
  return detrended.map((p) => [p[0] - meanX, p[1], p[2] - meanZ]);
}

function fixNativeInplace(gltf, bin, anim, boneRoot, hipIdx) {
  const uniqueInputs = new Set();
  for (const ch of anim.channels) {
    const sampler = anim.samplers[ch.sampler];
    uniqueInputs.add(sampler.input);
    if (ch.target.node === hipIdx && ch.target.path === 'translation') {
      const times = readFloatVec(gltf, bin, sampler.input, 1);
      const locs = readFloatVec(gltf, bin, sampler.output, 3);
      const pArm = locs.map((v) => {
        const rotated = qRot(boneRoot.rotation, v);
        return [
          boneRoot.translation[0] + rotated[0],
          boneRoot.translation[1] + rotated[1],
          boneRoot.translation[2] + rotated[2],
        ];
      });
      const inPlace = stripHorizontalMotion(pArm, times);
      const qInv = qConj(boneRoot.rotation);
      const fixedLoc = inPlace.map((p) =>
        qRot(qInv, [
          p[0] - boneRoot.translation[0],
          p[1] - boneRoot.translation[1],
          p[2] - boneRoot.translation[2],
        ]),
      );
      writeFloatVec(gltf, bin, sampler.output, fixedLoc, 3);
    }
  }
  for (const inputIdx of uniqueInputs) {
    const times = readFloatVec(gltf, bin, inputIdx, 1);
    const t0 = times[0] ?? 0;
    writeFloatVec(
      gltf,
      bin,
      inputIdx,
      times.map((t) => Math.max(0, t - t0)),
      1,
    );
  }
}

function buildSourceNeutralWorldRotations(kitGltf, kitParent) {
  const bindWorld = worldRotationsAt(kitGltf, kitParent, new Map());
  const overrides = new Map();
  for (const [name, angle] of [
    ['upperarm_l', -1.32],
    ['upperarm_r', 1.32],
  ]) {
    const idx = kitGltf.nodes.findIndex((n) => n.name === name);
    if (idx < 0) continue;
    const parentW = bindWorld.get(kitParent.get(idx)) ?? [0, 0, 0, 1];
    const desiredW = qNorm(qMul(qFromAxisAngle([0, 0, 1], angle), bindWorld.get(idx)));
    overrides.set(idx, qNorm(qMul(qConj(parentW), desiredW)));
  }
  return worldRotationsAt(kitGltf, kitParent, overrides);
}

function retargetFrameBones(ctx, srcWorldRots, tgtWorldRots, boneFrameQuats) {
  const { heroGltf, heroParent, heroIdleWorldRots, kitGltf, kitNeutralWorldRots, clipName } = ctx;
  const softHead = clipName === 'run' || clipName === 'sprint';
  for (const [srcName, tgtName] of BONE_RETARGET_ORDER) {
    const srcIdx = kitGltf.nodes.findIndex((n) => n.name === srcName);
    const tgtIdx = heroGltf.nodes.findIndex((n) => n.name === tgtName);
    if (srcIdx < 0 || tgtIdx < 0) continue;
    let deltaWorld = qNorm(qMul(srcWorldRots.get(srcIdx), qConj(kitNeutralWorldRots.get(srcIdx))));
    if (softHead && (tgtName === 'Head' || tgtName === 'NeckTwist01')) {
      deltaWorld = qSlerp([0, 0, 0, 1], deltaWorld, 0.55);
    }
    const tgtWorld = qNorm(qMul(deltaWorld, heroIdleWorldRots.get(tgtIdx)));
    tgtWorldRots.set(tgtIdx, tgtWorld);
    const pIdx = heroParent.get(tgtIdx);
    const parentWorld = tgtWorldRots.get(pIdx) ?? heroIdleWorldRots.get(pIdx);
    boneFrameQuats.get(tgtName).push(qNorm(qMul(qConj(parentWorld), tgtWorld)));
  }
}

function buildClipSamplers(ctx, timeAcc, hipLocalTrans, boneFrameQuats) {
  const { heroGltf, heroIdleFingerRots, binChunks, currentBytes, hipIdx } = ctx;
  const hipAcc = appendFloatAccessor(heroGltf, binChunks, currentBytes, hipLocalTrans, 3, 'VEC3');
  const samplers = [{ input: timeAcc, interpolation: 'LINEAR', output: hipAcc }];
  const channels = [{ sampler: 0, target: { node: hipIdx, path: 'translation' } }];
  for (const [, tgtName] of BONE_RETARGET_ORDER) {
    const tgtIdx = heroGltf.nodes.findIndex((n) => n.name === tgtName);
    const quats = boneFrameQuats.get(tgtName);
    if (tgtIdx < 0 || !quats?.length) continue;
    const acc = appendQuatAccessor(heroGltf, binChunks, currentBytes, quats);
    samplers.push({ input: timeAcc, interpolation: 'LINEAR', output: acc });
    channels.push({ sampler: samplers.length - 1, target: { node: tgtIdx, path: 'rotation' } });
  }
  const staticAcc = appendFloatAccessor(heroGltf, binChunks, currentBytes, [0], 1, 'SCALAR');
  for (const [nodeIdx, quat] of heroIdleFingerRots) {
    const acc = appendQuatAccessor(heroGltf, binChunks, currentBytes, [quat]);
    samplers.push({ input: staticAcc, interpolation: 'LINEAR', output: acc });
    channels.push({ sampler: samplers.length - 1, target: { node: nodeIdx, path: 'rotation' } });
  }
  return { samplers, channels };
}

function closeLoop(rows) {
  if (rows.length <= 2) return;
  rows.pop();
  rows.push([...rows[0]]);
}

function retargetKitClip(ctx) {
  const { heroGltf, heroIdleHipWorldY, kitGltf, kitBin, kitParent, kitIdlePelvisY, clipName } = ctx;
  const srcAnim = kitGltf.animations.find((a) => a.name === clipName);
  if (!srcAnim) throw new Error(`Clipe '${clipName}' ausente no arquivo de animações do kit`);
  const pelvisIdx = kitGltf.nodes.findIndex((n) => n.name === 'pelvis');
  const pelvisRotCh = srcAnim.channels.find(
    (c) => c.target.node === pelvisIdx && c.target.path === 'rotation',
  );
  const pelvisTransCh = srcAnim.channels.find(
    (c) => c.target.node === pelvisIdx && c.target.path === 'translation',
  );
  const rawTimes = readFloatVec(kitGltf, kitBin, srcAnim.samplers[pelvisRotCh.sampler].input, 1);
  const t0 = rawTimes[0] ?? 0;
  const times = rawTimes.map((t) => Math.max(0, t - t0));
  const timeAcc = appendFloatAccessor(
    heroGltf,
    ctx.binChunks,
    ctx.currentBytes,
    times,
    1,
    'SCALAR',
  );
  const srcPelvisTrans = readFloatVec(
    kitGltf,
    kitBin,
    srcAnim.samplers[pelvisTransCh.sampler].output,
    3,
  );
  const boneRootNode = heroGltf.nodes[ctx.boneRootIdx];
  const armNode = heroGltf.nodes[ctx.armIdx];
  const armScale = armNode.scale?.[0] ?? 1;
  const armRot = qNorm(armNode.rotation ?? [0, 0, 0, 1]);
  const boneRootRot = qNorm(boneRootNode.rotation ?? [0, 0, 0, 1]);
  const boneRootWorldRot = qNorm(qMul(armRot, boneRootRot));
  const hipScale = heroIdleHipWorldY / Math.max(kitIdlePelvisY, 0.1);
  const hipLocalTrans = [];
  const boneFrameQuats = new Map(BONE_RETARGET_ORDER.map(([, tgt]) => [tgt, []]));
  for (let f = 0; f < times.length; f += 1) {
    const srcFrame = readAnimOverridesAtFrame(kitGltf, kitBin, srcAnim, f);
    const seed = new Map([
      [ctx.armIdx, armRot],
      [ctx.boneRootIdx, boneRootWorldRot],
    ]);
    retargetFrameBones(
      ctx,
      worldRotationsAt(kitGltf, kitParent, srcFrame.rots),
      seed,
      boneFrameQuats,
    );
    const srcY = srcPelvisTrans[Math.min(f, srcPelvisTrans.length - 1)][1];
    const targetHipY = heroIdleHipWorldY + (srcY - kitIdlePelvisY) * hipScale;
    const unrotArm = qRot(qConj(armRot), [0, targetHipY / armScale, 0]);
    const localPos = unrotArm.map((val, axis) => val - boneRootNode.translation[axis]);
    hipLocalTrans.push(qRot(qConj(boneRootRot), localPos));
  }
  closeLoop(hipLocalTrans);
  for (const quats of boneFrameQuats.values()) closeLoop(quats);
  return { name: clipName, ...buildClipSamplers(ctx, timeAcc, hipLocalTrans, boneFrameQuats) };
}

function collectHeroSetup(gltf, bin, kitGltf, kitBin) {
  const boneRootIdx = gltf.nodes.findIndex((n) => n.name === 'BoneRoot');
  const hipIdx = gltf.nodes.findIndex((n) => n.name === 'Hip');
  const armIdx = gltf.nodes.findIndex((n) => n.name === 'Armature');
  if (boneRootIdx < 0 || hipIdx < 0 || armIdx < 0)
    throw new Error('Nós BoneRoot/Hip/Armature ausentes');
  const heroParent = buildParentMap(gltf);
  const kitParent = buildParentMap(kitGltf);
  const heroIdleAnim = gltf.animations.find((a) => a.name === 'idle');
  const heroIdleFrame = readAnimOverridesAtFrame(gltf, bin, heroIdleAnim, 0);
  const mappedTargets = new Set(BONE_RETARGET_ORDER.map(([, tgt]) => tgt));
  const heroIdleFingerRots = heroIdleAnim.channels
    .filter((ch) => ch.target.path === 'rotation')
    .map((ch) => [
      ch.target.node,
      gltf.nodes[ch.target.node]?.name ?? '',
      heroIdleFrame.rots.get(ch.target.node),
    ])
    .filter(([, name, q]) => q && !mappedTargets.has(name) && name !== 'BoneRoot')
    .map(([node, , q]) => [node, q]);
  const kitIdleAnim = kitGltf.animations.find((a) => a.name === 'idle');
  const kitPelvisIdx = kitGltf.nodes.findIndex((n) => n.name === 'pelvis');
  return {
    heroGltf: gltf,
    boneRootIdx,
    hipIdx,
    armIdx,
    heroParent,
    heroIdleWorldRots: worldRotationsAt(gltf, heroParent, heroIdleFrame.rots),
    heroIdleHipWorldY: worldPositionsAt(
      gltf,
      heroParent,
      heroIdleFrame.rots,
      heroIdleFrame.trans,
    ).get(hipIdx).t[1],
    heroIdleFingerRots,
    kitGltf,
    kitBin,
    kitParent,
    kitNeutralWorldRots: buildSourceNeutralWorldRotations(kitGltf, kitParent),
    kitIdlePelvisY: (readAnimOverridesAtFrame(kitGltf, kitBin, kitIdleAnim, 0).trans.get(
      kitPelvisIdx,
    ) ?? [0, 0.877, 0])[1],
  };
}

function main() {
  const [, , srcPath, outPath, kitPathArg] = process.argv;
  if (!srcPath || !outPath) {
    throw new Error(
      'Uso: node scripts/blender/hero-tripo-inplace.mjs <entrada.glb> <saida.glb> [kit_anims.glb]',
    );
  }
  const { gltf, bin } = parseGlb(srcPath);
  const { gltf: kitGltf, bin: kitBin } = parseGlb(kitPathArg ?? DEFAULT_KIT_ANIMS);
  const setup = collectHeroSetup(gltf, bin, kitGltf, kitBin);
  const nativeAnims = gltf.animations.filter((a) => a.name === 'idle' || a.name === 'walk');
  for (const anim of nativeAnims)
    fixNativeInplace(gltf, bin, anim, gltf.nodes[setup.boneRootIdx], setup.hipIdx);
  const binChunks = [bin];
  const currentBytes = { value: bin.length };
  const retargeted = RETARGET_CLIPS.map((clipName) =>
    retargetKitClip({ ...setup, clipName, binChunks, currentBytes }),
  );
  gltf.animations = [...nativeAnims, ...retargeted];
  const nextBin = Buffer.concat(binChunks);
  gltf.buffers[0].byteLength = nextBin.length;
  writeGlb(outPath, gltf, nextBin);
  console.log(
    `Herói in-place + retarget (${gltf.animations.map((a) => a.name).join(', ')}) salvo em: ${outPath}`,
  );
}

main();
