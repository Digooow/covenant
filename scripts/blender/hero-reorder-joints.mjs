// Reordena os joints da skin do herói para a ordem do kit (remapeia JOINTS_0 e IBMs).
// Ver character_hero_regions.py. Uso: node hero-reorder-joints.mjs <kit.glb> <heroi.glb> <saida.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const MATRIX_SIZE = 16;
const [, , refPath, srcPath, outPath] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

function remapJointIndices(doc, oldToNew) {
  const accessors = doc
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .map((prim) => prim.getAttribute('JOINTS_0'))
    .filter(Boolean);
  for (const accessor of accessors) {
    accessor.setArray(accessor.getArray().map((index) => oldToNew[index]));
  }
}

function reorderSkin(doc, skin, order) {
  const joints = skin.listJoints();
  const byName = new Map(joints.map((joint, index) => [joint.getName(), index]));
  const oldToNew = joints.map((joint) => order.indexOf(joint.getName()));
  if (oldToNew.some((index) => index < 0)) throw new Error('Osso do herói sem par no kit.');
  const ibm = skin.getInverseBindMatrices();
  const source = ibm.getArray().slice();
  const target = new Float32Array(source.length);
  order.forEach((name, next) => {
    const start = byName.get(name) * MATRIX_SIZE;
    target.set(source.subarray(start, start + MATRIX_SIZE), next * MATRIX_SIZE);
  });
  for (const joint of joints) skin.removeJoint(joint);
  for (const name of order) skin.addJoint(joints[byName.get(name)]);
  ibm.setArray(target);
  remapJointIndices(doc, oldToNew);
}

const reference = await io.read(refPath);
const order = reference
  .getRoot()
  .listSkins()[0]
  .listJoints()
  .map((joint) => joint.getName());
const doc = await io.read(srcPath);
for (const skin of doc.getRoot().listSkins()) reorderSkin(doc, skin, order);
await io.write(outPath, doc);
console.log('ok', outPath);
