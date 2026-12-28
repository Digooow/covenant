import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { NatureKit } from '../services/world-nature-kit.util';
import { GpuCullPass } from './gpu-cull.pass';
import { type GpuDrawTotals, GpuDrawStats } from './gpu-draw-stats';
import { writeFrameParams } from './gpu-frame-params.util';
import type { GpuFrame, GpuFrameLayer } from './gpu-frame.model';
import { createGpuLightLevels } from './gpu-light-levels.view';
import { GpuPageStore } from './gpu-page.store';
import { type GpuCatalog, buildGpuCatalog } from './gpu-scene-catalog';
import { type GpuDrawHost, GpuSceneDraws, sceneryDrawSlots } from './gpu-scene-draws.view';
import { GPU_CULL } from './gpu-visibility.wgsl';
import { markWantedSlots } from './gpu-visible-slots.util';

/** Meio milhão de lugares (~55 MB na placa): a região inteira e os pedaços em volta do herói. */
const START_CAPACITY = 2 ** 19;

/** Árvores, plantas e pedras desenhadas pela placa: a lista de objetos e as malhas de cada versão. */
export class GpuSceneryView implements GpuFrameLayer {
  readonly pages: GpuPageStore;
  private readonly pass: GpuCullPass;
  private readonly stats: GpuDrawStats;
  private readonly light: ReturnType<typeof createGpuLightLevels>;
  private readonly params = new ArrayBuffer(GPU_CULL.PARAM_FLOATS * 4);
  private catalogue: GpuCatalog | null = null;
  private draws: GpuSceneDraws | null = null;
  private wanted = new Uint8Array(0);

  constructor(private readonly host: GpuDrawHost & { readonly engine: WebGPUEngine }) {
    this.pass = new GpuCullPass(host.engine, START_CAPACITY);
    this.stats = new GpuDrawStats(host.engine._device);
    this.light = createGpuLightLevels(host.scene);
    this.pages = new GpuPageStore(
      {
        writeObjects: (start, data) => this.pass.writeObjects(start, data),
        writeModel: (index, model) => this.pass.writeModel(index, model),
        grow: (capacity) => {
          this.pass.grow(capacity);
          this.draws?.useInstances(this.pass.instances);
        },
      },
      START_CAPACITY,
    );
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
    const { args, instances } = this.pass;
    this.draws =
      args && new GpuSceneDraws(this.host, sceneryDrawSlots(this.catalogue.slots), args, instances);
  }

  encode(encoder: GPUCommandEncoder, frame: GpuFrame): () => void {
    const { catalogue, draws } = this;
    const { args } = this.pass;
    if (!catalogue || !draws || !args) return () => undefined;
    const { pages } = this;
    markWantedSlots(this.wanted, catalogue.models, pages.list(), pages.scales, frame.view);
    draws.bindPasses(frame.cameraPassId);
    draws.show(this.wanted);
    writeFrameParams(this.params, {
      ...frame,
      objects: pages.used,
      slots: catalogue.slotCount,
      draws: catalogue.draws.length,
      room: this.pass.room,
    });
    this.pass.run(encoder, this.params, { records: pages.used }, frame.pyramid);
    return this.stats.copy(encoder, args);
  }

  dispose(): void {
    this.draws?.dispose();
    this.stats.dispose();
    this.light.dispose();
    this.pass.dispose();
  }
}
