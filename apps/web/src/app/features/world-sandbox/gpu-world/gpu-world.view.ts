import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { NatureKit } from '../services/world-nature-kit.util';
import { SHADOW_CASTER_RADIUS_M } from '../services/world-scenery-batch.model';
import { GpuCullPass } from './gpu-cull.pass';
import { GPU_CULL } from './gpu-cull.wgsl';
import { GpuDepthPyramid } from './gpu-depth-pyramid';
import { type GpuDrawTotals, GpuDrawStats } from './gpu-draw-stats';
import { writeFrameParams } from './gpu-frame-params.util';
import { GpuFrameTarget } from './gpu-frame-target.view';
import { pixelsPerMeterAtOne } from './gpu-level.model';
import { createGpuLightLevels } from './gpu-light-levels.view';
import { GpuPageStore } from './gpu-page.store';
import { type GpuCatalog, buildGpuCatalog } from './gpu-scene-catalog';
import { GpuSceneDraws } from './gpu-scene-draws.view';
import { type GpuViewpoint, markWantedSlots } from './gpu-visible-slots.util';

/** Meio milhão de lugares (~55 MB na placa): a região inteira e os pedaços em volta do herói. */
const START_CAPACITY = 2 ** 19;

export interface GpuWorldHost {
  readonly scene: Scene;
  readonly engine: WebGPUEngine;
  readonly cast: (mesh: AbstractMesh) => void;
  readonly removeShadow?: (mesh: AbstractMesh) => void;
}

interface SceneWithIndexCount {
  readonly _activeIndices: { addCount: (count: number, fetch: boolean) => void };
}

/**
 * Mundo desenhado pela placa (doc 41). A CPU entrega a lista de objetos e, por quadro, só a
 * câmera; a placa escolhe o que aparece, em que versão, e escreve os próprios números de desenho.
 */
export class GpuWorldView {
  readonly pages: GpuPageStore;
  private readonly pass: GpuCullPass;
  private readonly stats: GpuDrawStats;
  private readonly light: ReturnType<typeof createGpuLightLevels>;
  private readonly params = new ArrayBuffer(GPU_CULL.PARAM_FLOATS * 4);
  private readonly drawnView = Matrix.Identity();
  private readonly observer;
  private catalogue: GpuCatalog | null = null;
  private draws: GpuSceneDraws | null = null;
  private wanted = new Uint8Array(0);
  private target: GpuFrameTarget | null = null;
  private pyramid: GpuDepthPyramid | null = null;
  private hasPrevious = false;
  private focus: { x: number; z: number } | null = null;

  constructor(private readonly host: GpuWorldHost) {
    this.pass = new GpuCullPass(host.engine, START_CAPACITY);
    this.stats = new GpuDrawStats(host.engine._device);
    this.light = createGpuLightLevels(host.scene);
    this.pages = new GpuPageStore(
      {
        writeObjects: (start, data) => this.pass.writeObjects(start, data),
        writeModel: (index, model) => this.pass.writeModel(index, model),
        grow: (capacity) => {
          this.pass.grow(capacity);
          this.draws?.useMatrices(this.pass.matrices);
        },
      },
      START_CAPACITY,
    );
    this.observer = host.scene.onBeforeCameraRenderObservable.add((camera) => {
      if (camera === host.scene.activeCamera) this.frame(camera);
    });
  }

  get catalog(): GpuCatalog | null {
    return this.catalogue;
  }

  get totals(): GpuDrawTotals {
    return this.stats.totals;
  }

  /** Modelos do jogo prontos: monta as malhas. As páginas precisam ser gravadas de novo depois. */
  useNature(kit: NatureKit): void {
    this.draws?.dispose();
    this.catalogue = buildGpuCatalog(kit, this.light.of);
    this.pass.setTables(this.catalogue);
    this.wanted = new Uint8Array(this.catalogue.slotCount);
    const { args, matrices } = this.pass;
    this.draws = args && new GpuSceneDraws(this.host, this.catalogue.slots, args, matrices);
  }

  /** Onde está o herói: a sombra e o miúdo do chão contam a partir dele. */
  setFocus(x: number, z: number): void {
    this.focus = { x, z };
  }

  dispose(): void {
    this.host.scene.onBeforeCameraRenderObservable.remove(this.observer);
    this.draws?.dispose();
    this.pyramid?.dispose();
    this.target?.dispose();
    this.stats.dispose();
    this.light.dispose();
    this.pass.dispose();
  }

  private frame(camera: Camera): void {
    const { catalogue, draws } = this;
    const { args } = this.pass;
    if (!catalogue || !draws || !args) return;
    const pyramid = this.fitTarget(camera);
    const view = this.viewpointOf(camera);
    markWantedSlots(this.wanted, catalogue.models, this.pages.list(), this.pages.scales, view);
    draws.bindPasses(camera.renderPassId);
    draws.show(this.wanted);
    this.writeParams(view, catalogue, pyramid);
    const device = this.host.engine._device;
    const encoder = device.createCommandEncoder({ label: 'mundo-placa' });
    if (this.hasPrevious) pyramid.build(encoder);
    this.pass.run(encoder, this.params, this.pages.used, pyramid.view);
    const read = this.stats.copy(encoder, args);
    device.queue.submit([encoder.finish()]);
    read();
    this.drawnView.copyFrom(this.host.scene.getTransformMatrix());
    this.hasPrevious = true;
    const counter = this.host.scene as unknown as SceneWithIndexCount;
    counter._activeIndices.addCount(this.stats.totals.triangles * 3, false);
  }

  /** Alvo e pirâmide no tamanho da tela; quando ele muda, a profundidade antiga não serve. */
  private fitTarget(camera: Camera): GpuDepthPyramid {
    const target = (this.target ??= new GpuFrameTarget(this.host.engine, camera));
    if (!target.fit() && this.pyramid) return this.pyramid;
    this.pyramid?.dispose();
    this.pyramid = new GpuDepthPyramid(this.host.engine._device, target.depth);
    this.hasPrevious = false;
    return this.pyramid;
  }

  private viewpointOf(camera: Camera): GpuViewpoint {
    const eye = camera.globalPosition;
    return {
      planes: this.host.scene.frustumPlanes,
      eyeX: eye.x,
      eyeY: eye.y,
      eyeZ: eye.z,
      pxPerMeter: pixelsPerMeterAtOne(this.host.engine.getRenderHeight(true), camera.fov),
    };
  }

  private writeParams(view: GpuViewpoint, catalogue: GpuCatalog, pyramid: GpuDepthPyramid): void {
    writeFrameParams(this.params, {
      view,
      focusX: this.focus?.x ?? view.eyeX,
      focusZ: this.focus?.z ?? view.eyeZ,
      shadowRadiusM: SHADOW_CASTER_RADIUS_M,
      objects: this.pages.used,
      slots: catalogue.slotCount,
      draws: catalogue.draws.length,
      previous: this.hasPrevious
        ? {
            view: this.drawnView,
            width: pyramid.sourceWidth,
            height: pyramid.sourceHeight,
            levels: pyramid.levelCount,
          }
        : null,
    });
  }
}
