import * as z from 'zod';

export const PerfPreferenceSchema = z.enum(['auto', 'ultra', 'balanced', 'lite']);

export const ScenarioIdSchema = z.enum([
  'contextual',
  'cidadela',
  'portal',
  'titulo',
  'criacao',
  'vale',
  'crepusculo',
  'floresta',
  'cidade',
]);
export type ScenarioId = z.infer<typeof ScenarioIdSchema>;

export const HardwareProfileSchema = z.object({
  tier: z.enum(['ultra', 'balanced', 'lite']),
  preference: PerfPreferenceSchema,
  reducedMotion: z.boolean(),
  coarsePointer: z.boolean(),
  webgl2Supported: z.boolean(),
  saveData: z.boolean(),
  deviceMemoryGb: z.number().positive().nullable(),
  hardwareConcurrency: z.number().int().positive().nullable(),
});

export type HardwareProfile = z.infer<typeof HardwareProfileSchema>;
