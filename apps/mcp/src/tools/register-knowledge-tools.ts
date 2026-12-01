import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  listDevkitResourceMetadata,
  readDevkitResourcePayload,
} from '../resources/register-devkit-resources.js';
import { searchDevkitKnowledge } from '../services/knowledge-reader.service.js';
import { runSyncTool } from './tool-response.util.js';

const SearchKnowledgeSchema = z
  .object({
    query: z
      .string()
      .trim()
      .min(2)
      .max(240)
      .describe('Technical question or keywords to search across docs and tokens.'),
    limit: z
      .number()
      .int()
      .min(1)
      .max(10)
      .default(5)
      .describe('Maximum ranked sections to return.'),
  })
  .strict();

const ReadResourceSchema = z
  .object({
    uri: z
      .string()
      .trim()
      .min(10)
      .max(160)
      .describe(
        'MCP resource URI such as covenant://devkit/architecture or covenant://devkit/design-tokens.',
      ),
  })
  .strict();

export function registerKnowledgeTools(server: McpServer, repoRoot: string): void {
  server.registerTool(
    'search_devkit_knowledge',
    {
      title: 'Search Project Docs & Design Knowledge',
      description:
        'Search allowlisted project documentation (README, AGENTS, docs/*.md) and design tokens for grounded architectural answers.',
      inputSchema: SearchKnowledgeSchema,
      annotations: { readOnlyHint: true },
    },
    (args) =>
      runSyncTool(() =>
        searchDevkitKnowledge({
          repoRoot,
          query: args.query,
          limit: args.limit,
        }),
      ),
  );

  server.registerTool(
    'read_devkit_resource',
    {
      title: 'Read Live Devkit MCP Resource',
      description:
        'Read one of the live Covenant Devkit MCP resources (architecture, design-tokens, assets-manifest, babylon-havok-presets, character-catalog).',
      inputSchema: ReadResourceSchema,
      annotations: { readOnlyHint: true },
    },
    (args) =>
      runSyncTool(() => {
        const resource = readDevkitResourcePayload(repoRoot, args.uri);
        if (!resource) {
          const available = listDevkitResourceMetadata()
            .map((entry) => entry.uri)
            .join(', ');
          throw new Error(`Unknown MCP resource "${args.uri}". Available URIs: ${available}`);
        }
        return resource;
      }),
  );
}
