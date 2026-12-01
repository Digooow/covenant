import * as z from 'zod';

export const DEVKIT_AGENT_PROMPT_VERSION = 'devkit-graph-v2' as const;

export const DEVKIT_MCP_TOOL_NAMES = [
  'inspect_glb_asset',
  'inspect_texture_assets',
  'generate_procedural_texture',
  'simulate_havok_physics',
  'scaffold_babylon_scene',
  'build_character_blueprint',
  'audit_hud_tokens_and_contrast',
  'run_workspace_check',
  'search_devkit_knowledge',
  'read_devkit_resource',
] as const;

export type DevkitMcpToolName = (typeof DEVKIT_MCP_TOOL_NAMES)[number];

export const DEVKIT_SENSITIVE_MCP_TOOLS: readonly DevkitMcpToolName[] = [
  'generate_procedural_texture',
  'run_workspace_check',
];

export const DevkitAgentProviderSchema = z.enum(['gemini', 'deterministic-fallback']);
export type DevkitAgentProvider = z.infer<typeof DevkitAgentProviderSchema>;

export const DevkitAgentCheckpointerModeSchema = z.enum(['postgres', 'memory']);
export type DevkitAgentCheckpointerMode = z.infer<typeof DevkitAgentCheckpointerModeSchema>;

export const DevkitAgentThreadStatusSchema = z.enum([
  'IDLE',
  'AWAITING_APPROVAL',
  'COMPLETED',
  'REJECTED',
  'FAILED',
]);
export type DevkitAgentThreadStatus = z.infer<typeof DevkitAgentThreadStatusSchema>;

export const DevkitToolExecutionStatusSchema = z.enum([
  'executed',
  'awaiting_approval',
  'rejected',
  'error',
]);

export const DevkitToolCallTraceSchema = z.object({
  toolName: z.string().min(1).max(80),
  status: DevkitToolExecutionStatusSchema,
  durationMs: z.number().int().nonnegative(),
  summary: z.string().max(1500),
});
export type DevkitToolCallTrace = z.infer<typeof DevkitToolCallTraceSchema>;

export const DevkitRagSourceSchema = z.object({
  sourcePath: z.string().min(1).max(200),
  title: z.string().min(1).max(160),
  section: z.string().min(1).max(160),
  snippet: z.string().min(1).max(600),
  matchType: z.enum(['hybrid', 'vector', 'lexical']),
  score: z.number().nonnegative(),
});
export type DevkitRagSource = z.infer<typeof DevkitRagSourceSchema>;

export const DevkitPendingCallItemSchema = z.object({
  toolName: z.string().min(1).max(80),
  argsPreview: z.record(z.string(), z.unknown()),
  requiresApproval: z.boolean(),
});
export type DevkitPendingCallItem = z.infer<typeof DevkitPendingCallItemSchema>;

export const DevkitPendingApprovalSchema = z.object({
  interruptId: z.string().min(1).max(128),
  toolName: z.string().min(1).max(80),
  reason: z.string().min(1).max(400),
  argsPreview: z.record(z.string(), z.unknown()),
  pendingCalls: z.array(DevkitPendingCallItemSchema).optional(),
  requestedAt: z.iso.datetime(),
});
export type DevkitPendingApproval = z.infer<typeof DevkitPendingApprovalSchema>;

export const DevkitAgentMessageSchema = z.object({
  id: z.string().min(1).max(128),
  role: z.enum(['user', 'assistant', 'system', 'tool']),
  content: z.string().max(24_000),
  toolCalls: z.array(DevkitToolCallTraceSchema).optional(),
  ragSources: z.array(DevkitRagSourceSchema).optional(),
  createdAt: z.iso.datetime(),
});
export type DevkitAgentMessage = z.infer<typeof DevkitAgentMessageSchema>;

export const DevkitAgentThreadSummarySchema = z.object({
  threadId: z.uuid(),
  title: z.string().min(1).max(120),
  status: DevkitAgentThreadStatusSchema,
  provider: DevkitAgentProviderSchema,
  modelName: z.string().min(1).max(80),
  promptVersion: z.string().min(1).max(40),
  lastNode: z.string().max(64).nullable(),
  totalTokensUsed: z.number().int().nonnegative(),
  pendingApproval: DevkitPendingApprovalSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type DevkitAgentThreadSummary = z.infer<typeof DevkitAgentThreadSummarySchema>;

export const DevkitAgentThreadDetailSchema = DevkitAgentThreadSummarySchema.extend({
  messages: z.array(DevkitAgentMessageSchema),
  mcpToolsAvailable: z.array(z.string().min(1).max(80)),
});
export type DevkitAgentThreadDetail = z.infer<typeof DevkitAgentThreadDetailSchema>;

export const DevkitAgentThreadListResponseSchema = z.object({
  items: z.array(DevkitAgentThreadSummarySchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
export type DevkitAgentThreadListResponse = z.infer<typeof DevkitAgentThreadListResponseSchema>;

export const DevkitMcpToolDescriptorSchema = z.object({
  name: z.string().min(1).max(80),
  title: z.string().min(1).max(120),
  description: z.string().min(1).max(500),
  requiresApproval: z.boolean(),
});
export type DevkitMcpToolDescriptor = z.infer<typeof DevkitMcpToolDescriptorSchema>;

export const DevkitMcpResourceDescriptorSchema = z.object({
  uri: z.string().min(1).max(160),
  name: z.string().min(1).max(80),
  title: z.string().min(1).max(120),
  description: z.string().min(1).max(400),
});
export type DevkitMcpResourceDescriptor = z.infer<typeof DevkitMcpResourceDescriptorSchema>;

export const DevkitMcpPromptDescriptorSchema = z.object({
  name: z.string().min(1).max(80),
  title: z.string().min(1).max(120),
  description: z.string().min(1).max(400),
  argumentNames: z.array(z.string().min(1).max(60)),
});
export type DevkitMcpPromptDescriptor = z.infer<typeof DevkitMcpPromptDescriptorSchema>;

export const DevkitRagStatusSchema = z.object({
  enabled: z.boolean(),
  backend: z.enum(['pgvector-hybrid', 'fts-hybrid', 'memory-hybrid']),
  embeddingMode: z.enum(['gemini', 'deterministic-lexical']),
  chunkCount: z.number().int().nonnegative(),
  sourceCount: z.number().int().nonnegative(),
});
export type DevkitRagStatus = z.infer<typeof DevkitRagStatusSchema>;

export const DevkitAgentCatalogResponseSchema = z.object({
  provider: DevkitAgentProviderSchema,
  modelName: z.string().min(1).max(80),
  checkpointerMode: DevkitAgentCheckpointerModeSchema,
  promptVersion: z.string().min(1).max(40),
  mcpTransport: z.enum(['in-memory', 'stdio']),
  dailyTokenBudget: z.number().int().nonnegative(),
  dailyTokensRemaining: z.number().int().nonnegative(),
  tools: z.array(DevkitMcpToolDescriptorSchema),
  resources: z.array(z.string().min(1).max(120)),
  resourceDetails: z.array(DevkitMcpResourceDescriptorSchema).optional(),
  promptTemplates: z.array(DevkitMcpPromptDescriptorSchema).optional(),
  rag: DevkitRagStatusSchema.optional(),
});
export type DevkitAgentCatalogResponse = z.infer<typeof DevkitAgentCatalogResponseSchema>;

export const DevkitPreferredToolSchema = z.enum(['auto', ...DEVKIT_MCP_TOOL_NAMES]);
export type DevkitPreferredTool = z.infer<typeof DevkitPreferredToolSchema>;

export const RunDevkitAgentInputSchema = z
  .object({
    threadId: z.uuid().optional(),
    prompt: z
      .string()
      .trim()
      .min(2, 'Descreva a tarefa técnica com ao menos 2 caracteres.')
      .max(2000, 'O prompt técnico não pode ultrapassar 2000 caracteres.'),
    preferredTool: DevkitPreferredToolSchema.default('auto'),
    aiConsentAccepted: z.literal(true, {
      error: 'Confirme o opt-in LGPD do Assistente Devkit IA antes de executar.',
    }),
  })
  .strict();
export type RunDevkitAgentInput = z.infer<typeof RunDevkitAgentInputSchema>;

export const ResumeDevkitAgentApprovalSchema = z
  .object({
    approved: z.boolean(),
    note: z.string().trim().max(300).optional(),
    aiConsentAccepted: z.literal(true, {
      error: 'Confirme o opt-in LGPD do Assistente Devkit IA para continuar.',
    }),
  })
  .strict();
export type ResumeDevkitAgentApprovalInput = z.infer<typeof ResumeDevkitAgentApprovalSchema>;

export const ListDevkitThreadsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).max(5000).default(0),
  })
  .strict();
export type ListDevkitThreadsQuery = z.infer<typeof ListDevkitThreadsQuerySchema>;

export const DevkitThreadIdParamSchema = z.uuid('Identificador de thread Devkit inválido.');
