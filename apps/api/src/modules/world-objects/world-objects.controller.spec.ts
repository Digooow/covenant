import { HttpStatus, StreamableFile } from '@nestjs/common';
import { FIXED_REGION } from '@covenant/shared';
import type { Response } from 'express';
import { WorldObjectsController } from './world-objects.controller';
import type { WorldObjectsService } from './world-objects.service';
import type { WorldRegionStore } from './world-region.store';

const PARAMS = { regionId: FIXED_REGION.id };
const ETAG = '"abc"';

function setup() {
  const file = jest
    .fn()
    .mockResolvedValue({ bytes: Buffer.from([1, 2, 3]), etag: ETAG });
  const changes = jest.fn().mockResolvedValue({ changes: [] });
  const setHeader = jest.fn();
  const status = jest.fn();
  const controller = new WorldObjectsController(
    { file } as unknown as WorldRegionStore,
    { changes } as unknown as WorldObjectsService,
  );
  const response = { setHeader, status } as unknown as Response;
  return { changes, controller, file, response, setHeader, status };
}

describe('WorldObjectsController', () => {
  it('entrega a lista e o tapete com a etiqueta da versão', async () => {
    const { controller, file, response, setHeader } = setup();
    const objects = await controller.objectsFile(PARAMS, undefined, response);
    const carpet = await controller.carpetFile(PARAMS, '"velha"', response);
    expect(objects).toBeInstanceOf(StreamableFile);
    expect(carpet).toBeInstanceOf(StreamableFile);
    expect(file.mock.calls).toEqual([
      [FIXED_REGION.id, 'objects'],
      [FIXED_REGION.id, 'carpet'],
    ]);
    expect(setHeader).toHaveBeenCalledWith('ETag', ETAG);
  });

  it('não manda os bytes de novo quando o navegador já tem essa versão', async () => {
    const { controller, response, status } = setup();
    await expect(
      controller.objectsFile(PARAMS, ETAG, response),
    ).resolves.toBeUndefined();
    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_MODIFIED);
  });

  it('lista as mudanças da região', async () => {
    const { changes, controller } = setup();
    await controller.changes(PARAMS, { after: '68:60:1:1' });
    expect(changes).toHaveBeenCalledWith(
      FIXED_REGION.id,
      '68:60:1:1',
      expect.any(Number),
    );
  });
});
