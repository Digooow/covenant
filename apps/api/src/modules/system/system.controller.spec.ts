import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { SystemController } from './system.controller';

describe('SystemController', () => {
  it('returns phase-2 platform modules catalog', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [SystemController],
      providers: [{ provide: ConfigService, useValue: { get: () => '' } }],
    }).compile();

    const controller = moduleRef.get(SystemController);
    const data = controller.getBootstrap();

    expect(data.phase).toBe('phase-2');
    expect(data.modules).toHaveLength(3);
    expect(
      data.modules.find((mod) => mod.id === 'character')?.requiresAccount,
    ).toBe(false);
    expect(
      data.modules.find((mod) => mod.id === 'world')?.requiresAccount,
    ).toBe(true);
    expect(
      data.modules.find((mod) => mod.id === 'combat')?.requiresAccount,
    ).toBe(true);
    await moduleRef.close();
  });
});
