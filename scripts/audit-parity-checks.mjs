import fs from "node:fs";
import path from "node:path";

function collectPatternErrors(content, rules) {
  const errors = [];
  for (const [shouldMatch, pattern, message] of rules) {
    if (pattern.test(content) !== shouldMatch) {
      errors.push(message);
    }
  }
  return errors;
}

function readRepoFile(repoRoot, segments) {
  const fullPath = path.join(repoRoot, ...segments);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, "utf8") : null;
}

export function findDevkitRbacViolations(controllerSrc, rbacSrc) {
  const controllerErrors = collectPatternErrors(controllerSrc, [
    [
      true,
      /@Roles\(['"]ADMIN['"]\)/,
      "devkit-agent.controller.ts must require @Roles('ADMIN').",
    ],
    [
      true,
      /@UseGuards\(AdminMfaGuard\)/,
      "devkit-agent.controller.ts must enforce AdminMfaGuard.",
    ],
  ]);
  const playerBlockMatch =
    /const PLAYER_BASE_SCOPES[^=]*=\s*\[([\s\S]*?)\];/.exec(rbacSrc);
  const playerBlock = playerBlockMatch ? playerBlockMatch[1] : "";
  const rbacErrors = playerBlock.includes("devkit:run")
    ? ["PLAYER_BASE_SCOPES in rbac.schemas.ts must not grant devkit:run."]
    : [];
  return [...controllerErrors, ...rbacErrors];
}

const PROD_ENV_GUARD_RE =
  /(?:process\.env\.NODE_ENV|process\.env\['NODE_ENV'\])\s*===\s*['"]production['"]/;

export function findMcpSandboxViolations(runnerSrc, glbSrc, textureSrc) {
  const runnerErrors = collectPatternErrors(runnerSrc, [
    [
      false,
      /env\s*:\s*process\.env/,
      "workspace-runner.service.ts must not pass raw process.env to subprocesses.",
    ],
    [
      true,
      /buildSanitizedWorkspaceEnv/,
      "workspace-runner.service.ts must sanitize subprocess env via buildSanitizedWorkspaceEnv.",
    ],
    [
      true,
      PROD_ENV_GUARD_RE,
      "workspace-runner.service.ts must fail closed when NODE_ENV === production.",
    ],
  ]);
  return [
    ...runnerErrors,
    ...collectPatternErrors(glbSrc, [
      [
        true,
        /ALLOWED_PUBLIC_ASSETS_PREFIX/,
        "glb-inspector.service.ts must enforce ALLOWED_PUBLIC_ASSETS_PREFIX.",
      ],
    ]),
    ...collectPatternErrors(textureSrc, [
      [
        true,
        /ALLOWED_PUBLIC_ASSETS_PREFIX/,
        "texture-toolkit.service.ts must enforce ALLOWED_PUBLIC_ASSETS_PREFIX.",
      ],
      [
        true,
        PROD_ENV_GUARD_RE,
        "texture-toolkit.service.ts must block disk writes in production.",
      ],
    ]),
  ];
}

export function findAuthHardeningViolations(
  passkeySrc,
  totpSrc,
  passkeyWebAuthnSrc,
) {
  return [
    ...collectPatternErrors(passkeySrc, [
      [
        true,
        /userVerification\s*:\s*['"]required['"]/,
        "passkey.service.ts must enforce userVerification: 'required'.",
      ],
      [
        true,
        /requireUserVerification\s*:\s*true/,
        "passkey.service.ts must enforce requireUserVerification: true.",
      ],
    ]),
    ...collectPatternErrors(passkeyWebAuthnSrc, [
      [
        true,
        /requireUserVerification\s*:\s*true/,
        "passkey-webauthn.util.ts must enforce requireUserVerification: true on login assertions.",
      ],
    ]),
    ...collectPatternErrors(totpSrc, [
      [
        false,
        /from\s+['"]argon2['"]/,
        "mfa-totp.service.ts must not import argon2 for password-only MFA bypass.",
      ],
      [
        false,
        /currentPassword/,
        "mfa-totp.service.ts must require a TOTP or backup code (not currentPassword) to disable 2FA.",
      ],
    ]),
  ];
}

export function findInfraHardeningViolations(composeSrc, dockerignoreSrc) {
  const composeErrors = collectPatternErrors(composeSrc, [
    [
      true,
      /COOKIE_SECURE\s*:/,
      "docker-compose.yml api service must configure COOKIE_SECURE.",
    ],
  ]);
  const ignoredEntries = new Set(
    dockerignoreSrc
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#")),
  );
  const requiredIgnores = [".agents", ".claude", ".cache", "scripts"];
  const missing = requiredIgnores
    .filter((entry) => !ignoredEntries.has(entry))
    .map((entry) => `.dockerignore must exclude ${entry}.`);
  return [...composeErrors, ...missing];
}

export function findBabylonGuardViolations(physicsSrc, hologramSrc) {
  return [
    ...collectPatternErrors(physicsSrc, [
      [
        true,
        /scene\.isDisposed/,
        "babylon-physics.util.ts must check scene.isDisposed around async Havok initialization.",
      ],
    ]),
    ...(/enableStageHavokPhysics\(/.test(hologramSrc)
      ? collectPatternErrors(hologramSrc, [
          [
            true,
            /enableStageHavokPhysics\(scene\)\.catch\(/,
            "character-hologram-babylon.renderer.ts must attach .catch(...) to enableStageHavokPhysics.",
          ],
        ])
      : []),
  ];
}

const FILE_SETS = {
  devkitController: [
    "apps",
    "api",
    "src",
    "modules",
    "devkit-agent",
    "devkit-agent.controller.ts",
  ],
  rbacSchemas: ["packages", "shared", "src", "schemas", "rbac.schemas.ts"],
  mcpRunner: ["apps", "mcp", "src", "services", "workspace-runner.service.ts"],
  mcpGlb: ["apps", "mcp", "src", "services", "glb-inspector.service.ts"],
  mcpTexture: ["apps", "mcp", "src", "services", "texture-toolkit.service.ts"],
  passkey: ["apps", "api", "src", "modules", "auth", "passkey.service.ts"],
  passkeyWebAuthn: [
    "apps",
    "api",
    "src",
    "modules",
    "auth",
    "passkey-webauthn.util.ts",
  ],
  totp: ["apps", "api", "src", "modules", "auth", "mfa-totp.service.ts"],
  compose: ["infra", "docker", "docker-compose.yml"],
  dockerignore: [".dockerignore"],
  physics: [
    "apps",
    "web",
    "src",
    "app",
    "core",
    "engine-ports",
    "babylon-physics.util.ts",
  ],
  hologram: [
    "apps",
    "web",
    "src",
    "app",
    "features",
    "character-studio",
    "services",
    "character-hologram-babylon.renderer.ts",
  ],
};

export function validateAuditSecurityInvariants(repoRoot) {
  const contents = {};
  const missingErrors = [];
  for (const [key, segments] of Object.entries(FILE_SETS)) {
    const src = readRepoFile(repoRoot, segments);
    if (src === null)
      missingErrors.push(`Missing file for audit check: ${segments.join("/")}`);
    else contents[key] = src;
  }
  if (missingErrors.length > 0) return missingErrors;

  return [
    ...findDevkitRbacViolations(
      contents.devkitController,
      contents.rbacSchemas,
    ),
    ...findMcpSandboxViolations(
      contents.mcpRunner,
      contents.mcpGlb,
      contents.mcpTexture,
    ),
    ...findAuthHardeningViolations(
      contents.passkey,
      contents.totp,
      contents.passkeyWebAuthn,
    ),
    ...findInfraHardeningViolations(contents.compose, contents.dockerignore),
    ...findBabylonGuardViolations(contents.physics, contents.hologram),
  ];
}
