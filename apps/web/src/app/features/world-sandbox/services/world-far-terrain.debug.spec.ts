import { Constants } from '@babylonjs/core/Engines/constants';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { createFarDebugMaterial, readFarDebugMode } from './world-far-terrain.debug';

describe('readFarDebugMode', () => {
  it('is off without the address flag', () => {
    expect(readFarDebugMode(undefined)).toBe(0);
    expect(readFarDebugMode('?perf=1')).toBe(0);
  });

  it('paints the rings with ?chaoLonge and draws them on top with ?chaoLonge=2', () => {
    expect(readFarDebugMode('?chaoLonge')).toBe(1);
    expect(readFarDebugMode('?chaoLonge=1')).toBe(1);
    expect(readFarDebugMode('?x=2&chaoLonge=2')).toBe(2);
  });
});

describe('createFarDebugMaterial', () => {
  it('keeps the depth test in mode 1 and draws over everything in mode 2', () => {
    const scene = new Scene(new NullEngine());
    const plain = createFarDebugMaterial(scene, 0, 1);
    const onTop = createFarDebugMaterial(scene, 1, 2);
    expect(plain.depthFunction).not.toBe(Constants.ALWAYS);
    expect(onTop.depthFunction).toBe(Constants.ALWAYS);
    expect(onTop.disableDepthWrite).toBe(true);
    scene.dispose();
  });
});
