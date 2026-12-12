// Empacota um herói com rig e animações do próprio Tripo sem mexer em malha, pesos ou clipes:
// só escala e gira o nó raiz (altura e frente do kit), tira o meshopt e limpa o sufixo ".001"
// dos clipes. Depois: gltf-transform webp --quality 88 e draco --quantization-volume scene.
// Uso: node hero-tripo-rig-pack.mjs <tripo.glb> <saida.glb> [escala]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

/** Tripo exporta com ~1 m de altura; o kit tem 1,809 m. */
const KIT_SCALE = 1.809;
const ROOT_NODE = 'Armature';
/** O Tripo olha para +X; o kit olha para +Z (giro de -90° em Y). */
const FACE_FORWARD = [0, -Math.SQRT1_2, 0, Math.SQRT1_2];
const [, , srcPath, outPath, scaleArg = String(KIT_SCALE)] = process.argv;

await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(srcPath);
const root = doc.getRoot();
const armature = root
  .listScenes()[0]
  .listChildren()
  .find((node) => node.getName() === ROOT_NODE);
if (!armature) throw new Error(`Nó ${ROOT_NODE} não encontrado em ${srcPath}`);
const scale = Number(scaleArg);
armature.setScale([scale, scale, scale]).setRotation(FACE_FORWARD);
for (const extension of root.listExtensionsUsed()) {
  if (extension.extensionName === 'EXT_meshopt_compression') extension.dispose();
}
for (const animation of root.listAnimations()) {
  animation.setName(animation.getName().replace(/\.\d+$/, ''));
}
await io.write(outPath, doc);
