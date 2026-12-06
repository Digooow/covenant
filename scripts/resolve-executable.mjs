import fs from 'node:fs';
import path from 'node:path';

const FIXED_EXECUTABLE_CANDIDATES = {
  git:
    process.platform === 'win32'
      ? [
          String.raw`C:\Program Files\Git\cmd\git.exe`,
          String.raw`C:\Program Files\Git\bin\git.exe`,
          String.raw`C:\Program Files (x86)\Git\cmd\git.exe`,
        ]
      : ['/usr/local/bin/git', '/usr/bin/git', '/bin/git', '/opt/homebrew/bin/git'],
  docker:
    process.platform === 'win32'
      ? [
          String.raw`C:\Program Files\Docker\Docker\resources\bin\docker.exe`,
          String.raw`C:\ProgramData\DockerDesktop\version-bin\docker.exe`,
        ]
      : ['/usr/local/bin/docker', '/usr/bin/docker', '/opt/homebrew/bin/docker'],
  ffmpeg:
    process.platform === 'win32'
      ? [
          String.raw`C:\Program Files\ffmpeg\bin\ffmpeg.exe`,
          String.raw`C:\ProgramData\chocolatey\bin\ffmpeg.exe`,
        ]
      : ['/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg'],
  blender: [],
};

function isExecutableFile(candidate) {
  try {
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function getExecutableSuffixes() {
  if (process.platform !== 'win32') {
    return [''];
  }
  const raw = process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM';
  const suffixes = raw
    .split(';')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return suffixes.includes('.exe') ? suffixes : ['.exe', ...suffixes];
}

function findInBlenderProgramFiles() {
  if (process.platform !== 'win32') {
    return null;
  }
  const baseDir = path.join(String.raw`C:\Program Files`, 'Blender Foundation');
  if (!fs.existsSync(baseDir)) {
    return null;
  }
  const versions = fs
    .readdirSync(baseDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => b.localeCompare(a));

  for (const versionDir of versions) {
    const candidate = path.join(baseDir, versionDir, 'blender.exe');
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

function findInAbsolutePathDirs(commandName) {
  const rawPath = process.env.PATH ?? '';
  const suffixes = getExecutableSuffixes();
  const hasExt = path.extname(commandName).length > 0;

  for (const dirEntry of rawPath.split(path.delimiter)) {
    const dir = dirEntry.trim().replaceAll('"', '');
    if (!dir || !path.isAbsolute(dir)) {
      continue;
    }
    const candidates = hasExt
      ? [path.join(dir, commandName)]
      : suffixes.map((ext) => path.join(dir, `${commandName}${ext}`));
    const match = candidates.find((candidate) => isExecutableFile(candidate));
    if (match) {
      return match;
    }
  }
  return null;
}

export function findExecutable(commandName) {
  const fixedList = FIXED_EXECUTABLE_CANDIDATES[commandName] ?? [];
  const fixedMatch = fixedList.find((candidate) => isExecutableFile(candidate));
  if (fixedMatch) {
    return fixedMatch;
  }

  const fromPath = findInAbsolutePathDirs(commandName);
  if (fromPath) {
    return fromPath;
  }

  if (commandName === 'blender') {
    return findInBlenderProgramFiles();
  }

  return null;
}

export function resolveExecutable(commandName, errorMessage) {
  const resolved = findExecutable(commandName);
  if (!resolved) {
    throw new Error(errorMessage ?? `Executable "${commandName}" not found in system paths.`);
  }
  return resolved;
}
