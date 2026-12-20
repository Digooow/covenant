import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import promptSpecs from './devkit-prompts.data.json';

export function listDevkitPromptMetadata(): ReadonlyArray<{
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly argumentNames: string[];
}> {
  return promptSpecs.map((spec) => ({
    name: spec.name,
    title: spec.title,
    description: spec.description,
    argumentNames: [spec.argName],
  }));
}

export function registerDevkitPrompts(server: McpServer): void {
  for (const spec of promptSpecs) {
    server.registerPrompt(
      spec.name,
      {
        title: spec.title,
        description: spec.description,
        argsSchema: { [spec.argName]: z.string().describe(spec.argDescription) },
      },
      (args) => ({
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: spec.lines
                .join('\n')
                .replaceAll(`{{${spec.argName}}}`, args[spec.argName] ?? spec.fallback),
            },
          },
        ],
      }),
    );
  }
}
