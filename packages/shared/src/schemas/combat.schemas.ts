import * as z from 'zod';

/** Dimensões e limites do primeiro protótipo de combate tático (`MEL-21`). */
export const COMBAT_ARENA = {
  COLUMNS: 6,
  ROWS: 4,
  TURN_LIMIT: 30,
  LOG_LIMIT: 12,
} as const;

const CombatUnitIdSchema = z.string().min(1).max(32);

export const CombatPositionSchema = z
  .object({
    col: z
      .number()
      .int()
      .min(0)
      .max(COMBAT_ARENA.COLUMNS - 1),
    row: z
      .number()
      .int()
      .min(0)
      .max(COMBAT_ARENA.ROWS - 1),
  })
  .strict();

export const CombatSideSchema = z.enum(['hero', 'foe']);

export const CombatUnitSchema = z
  .object({
    id: CombatUnitIdSchema,
    name: z.string().min(1).max(40),
    side: CombatSideSchema,
    hp: z.number().int().min(0),
    maxHp: z.number().int().positive(),
    attack: z.number().int().nonnegative(),
    defense: z.number().int().nonnegative(),
    range: z.number().int().positive(),
    move: z.number().int().positive(),
    guarding: z.boolean(),
    position: CombatPositionSchema,
  })
  .strict();

export const CombatStatusSchema = z.enum(['active', 'victory', 'defeat']);

export const CombatLogEntrySchema = z
  .object({
    turn: z.number().int().positive(),
    text: z.string().min(1).max(160),
  })
  .strict();

export const CombatMatchStateSchema = z
  .object({
    matchId: z.uuid(),
    turn: z.number().int().positive(),
    status: CombatStatusSchema,
    units: z.array(CombatUnitSchema).min(2).max(8),
    log: z.array(CombatLogEntrySchema).max(COMBAT_ARENA.LOG_LIMIT),
  })
  .strict();

/** Uma ação do herói por turno; o servidor resolve a resposta dos inimigos. */
export const CombatActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('move'), to: CombatPositionSchema }).strict(),
  z.object({ type: z.literal('attack'), targetId: CombatUnitIdSchema }).strict(),
  z.object({ type: z.literal('guard') }).strict(),
]);

export type CombatPosition = z.infer<typeof CombatPositionSchema>;
export type CombatSide = z.infer<typeof CombatSideSchema>;
export type CombatUnit = z.infer<typeof CombatUnitSchema>;
export type CombatStatus = z.infer<typeof CombatStatusSchema>;
export type CombatLogEntry = z.infer<typeof CombatLogEntrySchema>;
export type CombatMatchState = z.infer<typeof CombatMatchStateSchema>;
export type CombatAction = z.infer<typeof CombatActionSchema>;
