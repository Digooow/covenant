import type { CharacterSkillsService } from './character-skills.service';
import { InventoryController } from './inventory.controller';
import type { InventoryService } from './inventory.service';

const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const ACCOUNT = { accountId: '550e8400-e29b-41d4-a716-446655440000' } as never;

describe('InventoryController', () => {
  const inventoryService = { getInventory: jest.fn() };
  const skillsService = { getSkills: jest.fn() };
  const controller = new InventoryController(
    inventoryService as unknown as InventoryService,
    skillsService as unknown as CharacterSkillsService,
  );

  it('repassa a leitura do inventário com a conta da sessão', async () => {
    inventoryService.getInventory.mockResolvedValue({ items: [] });
    await controller.getInventory(ACCOUNT, CHARACTER_ID);
    expect(inventoryService.getInventory).toHaveBeenCalledWith(
      '550e8400-e29b-41d4-a716-446655440000',
      CHARACTER_ID,
    );
  });

  it('repassa a leitura das skills com a conta da sessão', async () => {
    skillsService.getSkills.mockResolvedValue({ skills: [] });
    await controller.getSkills(ACCOUNT, CHARACTER_ID);
    expect(skillsService.getSkills).toHaveBeenCalledWith(
      '550e8400-e29b-41d4-a716-446655440000',
      CHARACTER_ID,
    );
  });
});
