// Reduz a casca da árvore (só posições) até o alvo de triângulos com o meshoptimizer.
// Solda por posição antes, porque as emendas de UV travam a redução. Ver env_tree_tripo_shell.py.
// Uso: node tree-simplify.mjs <casca.glb> <saida.glb> <triangulos>
import { Document, NodeIO } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';

const WELD_SCALE = 1e5;
const TARGET_ERROR = 1;
const [, , srcPath, outPath, targetTris] = process.argv;
const io = new NodeIO();

function weldedGeometry(doc) {
  const positions = [];
  const indices = [];
  const byKey = new Map();
  const point = [0, 0, 0];
  for (const prim of doc
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())) {
    const accessor = prim.getAttribute('POSITION');
    const remap = new Uint32Array(accessor.getCount());
    for (let index = 0; index < accessor.getCount(); index += 1) {
      accessor.getElement(index, point);
      const key = point.map((value) => Math.round(value * WELD_SCALE)).join(',');
      if (!byKey.has(key)) {
        byKey.set(key, positions.length / 3);
        positions.push(...point);
      }
      remap[index] = byKey.get(key);
    }
    const source = prim.getIndices();
    const count = source ? source.getCount() : accessor.getCount();
    for (let index = 0; index < count; index += 1) {
      indices.push(remap[source ? source.getScalar(index) : index]);
    }
  }
  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
  };
}

function compact(positions, indices) {
  const used = new Map();
  const outPositions = [];
  const outIndices = new Uint32Array(indices.length);
  indices.forEach((vertex, index) => {
    if (!used.has(vertex)) {
      used.set(vertex, outPositions.length / 3);
      outPositions.push(
        positions[vertex * 3],
        positions[vertex * 3 + 1],
        positions[vertex * 3 + 2],
      );
    }
    outIndices[index] = used.get(vertex);
  });
  return { positions: new Float32Array(outPositions), indices: outIndices };
}

function writeMesh({ positions, indices }) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const prim = doc
    .createPrimitive()
    .setAttribute(
      'POSITION',
      doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer),
    )
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer));
  const mesh = doc.createMesh('casca').addPrimitive(prim);
  doc.createScene().addChild(doc.createNode('casca').setMesh(mesh));
  return io.write(outPath, doc);
}

await MeshoptSimplifier.ready;
const { positions, indices } = weldedGeometry(await io.read(srcPath));
const target = Number(targetTris) * 3;
const [reduced] = MeshoptSimplifier.simplify(indices, positions, 3, target, TARGET_ERROR, []);
await writeMesh(compact(positions, reduced));
console.log(`${indices.length / 3} -> ${reduced.length / 3} triângulos`);
