import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { SHADOW_CASTER_RADIUS_M } from '../services/world-scenery-batch.model';
import { GpuDepthPyramid } from './gpu-depth-pyramid';
import type { GpuFrame, GpuFrameLayer } from './gpu-frame.model';
import { GpuFrameTarget } from './gpu-frame-target.view';
import { pixelsPerMeterAtOne } from './gpu-level.model';
import type { GpuViewpoint } from './gpu-visible-slots.util';

interface SceneWithIndexCount {
  readonly _activeIndices: { addCount: (count: number, fetch: boolean) => void };
}

/**
 * Mundo desenhado pela placa (doc 41). A CPU entrega as listas de objetos e, por quadro, só a
 * câmera; a placa escolhe o que aparece, em que versão, e escreve os próprios números de desenho.
 * Aqui ficam o quadro (alvo e profundidade) e a ordem das contas; cada lista é uma `GpuFrameLayer`.
 */
export class GpuWorldView {
  private readonly drawnView = Matrix.Identity();
  private readonly observer;
  private target: GpuFrameTarget | null = null;
  private pyramid: GpuDepthPyramid | null = null;
  private hasPrevious = false;
  private focus: { x: number; z: number } | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly engine: WebGPUEngine,
    private readonly layers: readonly GpuFrameLayer[],
  ) {
    this.observer = scene.onBeforeCameraRenderObservable.add((camera) => {
      if (camera === scene.activeCamera) this.frame(camera);
    });
  }

  /** Onde está o herói: o mapa de sombras é em volta dele. */
  setFocus(x: number, z: number): void {
    this.focus = { x, z };
  }

  dispose(): void {
    this.scene.onBeforeCameraRenderObservable.remove(this.observer);
    for (const layer of this.layers) layer.dispose();
    this.pyramid?.dispose();
    this.target?.dispose();
  }

  private frame(camera: Camera): void {
    const pyramid = this.fitTarget(camera);
    const frame = this.frameOf(camera, pyramid);
    const device = this.engine._device;
    const encoder = device.createCommandEncoder({ label: 'mundo-placa' });
    if (this.hasPrevious) pyramid.build(encoder);
    const afterSubmit = this.layers.map((layer) => layer.encode(encoder, frame));
    device.queue.submit([encoder.finish()]);
    for (const read of afterSubmit) read();
    this.drawnView.copyFrom(this.scene.getTransformMatrix());
    this.hasPrevious = true;
    this.countTriangles();
  }

  /** Alvo e pirâmide no tamanho da tela; quando ele muda, a profundidade antiga não serve. */
  private fitTarget(camera: Camera): GpuDepthPyramid {
    const target = (this.target ??= new GpuFrameTarget(this.engine, camera));
    if (!target.fit() && this.pyramid) return this.pyramid;
    this.pyramid?.dispose();
    this.pyramid = new GpuDepthPyramid(this.engine._device, target.depth);
    this.hasPrevious = false;
    return this.pyramid;
  }

  private frameOf(camera: Camera, pyramid: GpuDepthPyramid): GpuFrame {
    const view = this.viewpointOf(camera);
    return {
      view,
      cameraPassId: camera.renderPassId,
      pyramid: pyramid.view,
      focusX: this.focus?.x ?? view.eyeX,
      focusZ: this.focus?.z ?? view.eyeZ,
      shadowRadiusM: SHADOW_CASTER_RADIUS_M,
      previous: this.hasPrevious
        ? {
            view: this.drawnView,
            width: pyramid.sourceWidth,
            height: pyramid.sourceHeight,
            levels: pyramid.levelCount,
          }
        : null,
    };
  }

  private viewpointOf(camera: Camera): GpuViewpoint {
    const eye = camera.globalPosition;
    return {
      planes: this.scene.frustumPlanes,
      eyeX: eye.x,
      eyeY: eye.y,
      eyeZ: eye.z,
      pxPerMeter: pixelsPerMeterAtOne(this.engine.getRenderHeight(true), camera.fov),
    };
  }

  /** O painel conta índices na CPU, que não sabe quantas cópias a placa desenhou. */
  private countTriangles(): void {
    const triangles = this.layers.reduce((sum, layer) => sum + layer.totals.triangles, 0);
    const counter = this.scene as unknown as SceneWithIndexCount;
    counter._activeIndices.addCount(triangles * 3, false);
  }
}
