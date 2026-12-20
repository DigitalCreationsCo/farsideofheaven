// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlas } from '../src/atlas.js';
import { createExploration } from '../src/exploration.js';
import { writePlayerState } from '../src/player.js';
import { createVisitedStore } from '../src/visited.js';
import registry from '../worlds/registry.json';

const manifests = registry.map(id => ({ id, biome: 'city', halfSize: 20 }));
const storage = localStorage;
const setup = (options = {}) => createExploration({ storage, manifests, query: new URLSearchParams(), ...options });
const pose = { position: { i: 3, j: -2, u: .42, v: -.63 }, heading: -1.2, pitch: .35, lift: 4, localHeight: 28 };

beforeEach(() => storage.clear());

describe('exploration saves', () => {
  it.each([[0, 'strada'], [.5, 'sublevel-studio'], [.99, 'seijaku']])('chooses an eligible starter for a new player (%s)', (roll, starter) => {
    const first = setup({ random: () => roll });
    expect(first.atlas.worldAt(0, 0).id).toBe(starter);
    expect(first.savedPlayer).toBeNull();
    expect(first.atlas.worlds.map(world => world.id)).toEqual([...registry].sort());
  });

  it('restores the atlas, visited worlds and complete pose in a new session', () => {
    const first = setup({ random: () => .99 });
    first.save({ ...pose, position: { i: 0, j: 0, u: 0, v: 0 } });
    first.save(pose);
    const previousWorld = first.atlas.worldAt(pose.position.i, pose.position.j).id;
    const random = vi.fn(() => 0);
    const reopened = setup({ random });
    expect(random).not.toHaveBeenCalled();
    expect(reopened.atlas.worldAt(0, 0).id).toBe('seijaku');
    expect(reopened.savedPlayer).toMatchObject({ ...pose, worldId: previousWorld });
    expect(reopened.visited.all()).toEqual(first.visited.all());
  });

  it('recovers existing saves even when the old atlas was missing worlds', () => {
    const old = manifests.filter(world => ['frozen-battle', 'sublevel-studio', 'lanternfall'].includes(world.id));
    const oldAtlas = createAtlas(old);
    const suffix = `${old.map(world => world.id).sort().join(',')}:similar::`;
    writePlayerState(storage, `colonies:player:v1:${suffix}`, pose);
    const visited = createVisitedStore(storage, `colonies:visited:v1:${suffix}`);
    visited.add('frozen-battle', 0, 1);
    visited.add('lanternfall', 4, 3);
    const previousWorld = oldAtlas.worldAt(pose.position.i, pose.position.j).id;
    const reopened = setup({ random: () => .99 });
    expect(reopened.visited.all()).toEqual(visited.all());
    expect(reopened.savedPlayer).toMatchObject({ ...pose, position: { u: pose.position.u, v: pose.position.v } });
    const restored = reopened.savedPlayer.position;
    expect(reopened.atlas.worldAt(restored.i, restored.j).id).toBe(previousWorld);
    reopened.save(reopened.savedPlayer);
    const again = setup({ random: () => 0 });
    expect(again.savedPlayer).toEqual(reopened.savedPlayer);
  });

  it('keeps visits when the available world roster changes', () => {
    const first = setup({ random: () => 0 });
    const origin = { ...pose, position: { i: 0, j: 0, u: .25, v: -.5 } };
    first.save(origin);
    first.visited.add('frozen-battle', 4, 5);
    const next = setup({ manifests: manifests.filter(world => world.id !== 'frozen-battle') });
    expect(next.visited.has('frozen-battle')).toBe(true);
    expect(next.savedPlayer).toMatchObject(origin);
  });

  it('merges visited worlds written by another open tab', () => {
    const first = setup({ random: () => 0 });
    const second = setup({ random: () => 0 });
    first.visited.add('strada', 0, 0);
    second.visited.add('freeblock', 1, 0);
    first.visited.add('seijaku', 2, 0);
    expect(setup().visited.all().map(entry => entry.id)).toEqual(['strada', 'freeblock', 'seijaku']);
  });

  it('keeps explicit preview poses isolated and tolerates unavailable storage', () => {
    const first = setup({ random: () => 0 });
    first.save(pose);
    const preview = setup({ query: new URLSearchParams('worlds=lanternfall&start=lanternfall'), idsOnly: ['lanternfall'],
      manifests: manifests.filter(world => world.id === 'lanternfall') });
    expect(preview.atlas.worldAt(0, 0).id).toBe('lanternfall');
    expect(preview.savedPlayer).toBeNull();
    preview.save(pose);
    expect(setup().savedPlayer).toMatchObject(pose);
    const unavailable = setup({ storage: null, random: () => 0 });
    expect(() => unavailable.save(pose)).not.toThrow();
  });
});
