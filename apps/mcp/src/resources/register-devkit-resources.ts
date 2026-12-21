import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getCharacterDevkitCatalog } from '../services/character-blueprint.service.js';
import { readDesignTokens, readWebBudgets } from '../services/hud-devkit.service.js';
import {
  type PhysicsPresetInput,
  simulatePhysicsPreset,
} from '../services/physics-preset.service.js';
import { inspectTextureDirectory } from '../services/texture-toolkit.service.js';
import resourceData from './devkit-resources.data.json';

interface ResourceSpec {
  readonly name: string;
  readonly uri: string;
  readonly title: string;
  readonly description: string;
  readonly mimeType: string;
  readonly payload?: unknown;
}

const RESOURCE_SPECS: readonly ResourceSpec[] = resourceData.resources;
const PHYSICS_PRESETS = resourceData.physicsPresets as {
  readonly playerCapsule: PhysicsPresetInput;
  readonly projectileFast: PhysicsPresetInput;
};

function buildResourcePayload(spec: ResourceSpec, repoRoot: string): unknown {
  if (spec.name === 'design-tokens') {
    return {
      source: 'apps/web/src/styles/_tokens.scss',
      tokens: readDesignTokens(repoRoot),
      webBudgets: readWebBudgets(repoRoot),
    };
  }
  if (spec.name === 'assets-manifest') {
    return inspectTextureDirectory(repoRoot, 'apps/web/public/assets');
  }
  if (spec.name === 'babylon-havok-presets') {
    return {
      playerCapsule: simulatePhysicsPreset(PHYSICS_PRESETS.playerCapsule),
      projectileFast: simulatePhysicsPreset(PHYSICS_PRESETS.projectileFast),
    };
  }
  if (spec.name === 'character-catalog') return getCharacterDevkitCatalog();
  return spec.payload;
}

export function readDevkitResourcePayload(
  repoRoot: string,
  uri: string,
): {
  readonly uri: string;
  readonly title: string;
  readonly mimeType: string;
  readonly data: unknown;
} | null {
  const spec = RESOURCE_SPECS.find((entry) => entry.uri === uri.trim());
  if (!spec) {
    return null;
  }
  return {
    uri: spec.uri,
    title: spec.title,
    mimeType: spec.mimeType,
    data: buildResourcePayload(spec, repoRoot),
  };
}

export function listDevkitResourceMetadata(): ReadonlyArray<{
  readonly uri: string;
  readonly name: string;
  readonly title: string;
  readonly description: string;
}> {
  return RESOURCE_SPECS.map(({ uri, name, title, description }) => ({
    uri,
    name,
    title,
    description,
  }));
}

export function registerDevkitResources(server: McpServer, repoRoot: string): void {
  for (const spec of RESOURCE_SPECS) {
    server.registerResource(
      spec.name,
      spec.uri,
      {
        title: spec.title,
        description: spec.description,
        mimeType: spec.mimeType,
      },
      (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: spec.mimeType,
            text: JSON.stringify(buildResourcePayload(spec, repoRoot), null, 2),
          },
        ],
      }),
    );
  }
}
