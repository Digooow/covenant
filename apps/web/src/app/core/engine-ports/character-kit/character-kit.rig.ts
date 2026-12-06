import type { Skeleton } from '@babylonjs/core/Bones/skeleton';

export function unprefixedName(name: string): string {
  return name.slice(name.lastIndexOf(':') + 1);
}

export function skeletonsShareRig(base: Skeleton, part: Skeleton): boolean {
  if (base.bones.length !== part.bones.length) return false;
  return base.bones.every(
    (bone, index) => unprefixedName(bone.name) === unprefixedName(part.bones[index]?.name ?? ''),
  );
}
