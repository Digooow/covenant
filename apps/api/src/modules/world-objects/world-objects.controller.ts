import {
  Controller,
  Get,
  Header,
  Headers,
  HttpStatus,
  Param,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type WorldObjectChangesPage,
  type WorldObjectChangesQuery,
  WorldObjectChangesQuerySchema,
  type WorldRegionParams,
  WorldRegionParamsSchema,
} from '@covenant/shared';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { WorldObjectsService } from './world-objects.service';
import { type RegionFileKind, WorldRegionStore } from './world-region.store';

const REGION_PIPE = new ZodValidationPipe(WorldRegionParamsSchema);

/** Lista fixa de objetos de uma região: pública, sem dado de conta, igual para todo jogador. */
@Public()
@Throttle({ default: { limit: 240, ttl: 60_000 } })
@Controller('world/regions/:regionId')
export class WorldObjectsController {
  constructor(
    private readonly regions: WorldRegionStore,
    private readonly objects: WorldObjectsService,
  ) {}

  @Get('objects')
  objectsFile(
    @Param(REGION_PIPE) { regionId }: WorldRegionParams,
    @Headers('if-none-match') known: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile | undefined> {
    return this.send(regionId, 'objects', known, response);
  }

  @Get('carpet')
  carpetFile(
    @Param(REGION_PIPE) { regionId }: WorldRegionParams,
    @Headers('if-none-match') known: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile | undefined> {
    return this.send(regionId, 'carpet', known, response);
  }

  @Get('changes')
  @Header('Cache-Control', 'no-store')
  changes(
    @Param(REGION_PIPE) { regionId }: WorldRegionParams,
    @Query(new ZodValidationPipe(WorldObjectChangesQuerySchema))
    { after }: WorldObjectChangesQuery,
  ): Promise<WorldObjectChangesPage> {
    return this.objects.changes(regionId, after, Date.now());
  }

  /** O navegador guarda o arquivo e só pergunta se mudou (`ETag`). */
  private async send(
    regionId: string,
    kind: RegionFileKind,
    known: string | undefined,
    response: Response,
  ): Promise<StreamableFile | undefined> {
    const { bytes, etag } = await this.regions.file(regionId, kind);
    response.setHeader('Cache-Control', 'public, no-cache');
    response.setHeader('ETag', etag);
    if (known === etag) {
      response.status(HttpStatus.NOT_MODIFIED);
      return undefined;
    }
    return new StreamableFile(bytes);
  }
}
