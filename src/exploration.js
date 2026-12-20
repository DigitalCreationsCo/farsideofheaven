// The save namespace identifies the requested atlas, even if an adapter temporarily fails to load.
import { createAtlas } from './atlas.js';
import { readPlayerState, writePlayerState } from './player.js';
import { createVisitedStore } from './visited.js';

const START_WORLDS = ['strada', 'sublevel-studio', 'seijaku'];

function legacyRosters(storage, manifests, idsOnly, suffix) {
  const current = manifests.map(world => world.id).sort().join(',');
  if (idsOnly) return [current];
  const rosters = new Set();
  try {
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      const prefix = /^colonies:(?:player|visited):v1:/.exec(key);
      if (prefix && key.endsWith(suffix)) {
        const roster = key.slice(prefix[0].length, -suffix.length);
        if (roster.split(',').every(id => manifests.some(world => world.id === id))) rosters.add(roster);
      }
    }
  } catch { /* Storage may be unavailable. */ }
  rosters.delete(current);
  return [...rosters, current];
}

// A roster change can reshuffle a cell. Keep the occupied world and its local coordinates by
// finding the closest occurrence of that world on the new atlas.
function restorePosition(saved, atlas) {
  if (!saved?.worldId || atlas.worldAt(saved.position.i, saved.position.j).id === saved.worldId) return saved;
  if (!atlas.worlds.some(world => world.id === saved.worldId)) return null;
  const { i, j } = saved.position;
  for (let radius = 1; radius <= 64; radius++) {
    for (let di = -radius; di <= radius; di++) {
      const dj = radius - Math.abs(di);
      for (const offset of dj === 0 ? [0] : [dj, -dj]) {
        if (atlas.worldAt(i + di, j + offset).id === saved.worldId) {
          return { ...saved, position: { ...saved.position, i: i + di, j: j + offset } };
        }
      }
    }
  }
  return null;
}

export function createExploration({ storage, manifests, idsOnly, query, random = Math.random }) {
  const matching = query.get('matching') === 'random' ? 'random' : 'similar';
  const seed = Number(query.get('seed')) || 0;
  const requestedStart = query.get('start');
  const explicitStart = manifests.some(world => world.id === requestedStart) ? requestedStart : null;
  const suffix = `:${matching}:${query.get('seed') ?? ''}:${requestedStart ?? ''}`;
  const scope = `${idsOnly ? [...new Set(idsOnly)].sort().join(',') : 'all'}${suffix}`;
  const playerKey = `colonies:player:v2:${scope}`;
  const visitedKey = `colonies:visited:v2:${scope}`;
  const visited = createVisitedStore(storage, visitedKey);
  let saved = readPlayerState(storage, playerKey);

  if (!saved) {
    for (const roster of legacyRosters(storage, manifests, idsOnly, suffix).reverse()) {
      const previousVisited = createVisitedStore(storage, `colonies:visited:v1:${roster}${suffix}`);
      for (const entry of previousVisited.all()) {
        if (!visited.has(entry.id)) visited.add(entry.id, entry.i, entry.j);
      }
      const previous = !saved && readPlayerState(storage, `colonies:player:v1:${roster}${suffix}`);
      if (previous) {
        const ids = roster.split(',');
        const previousAtlas = createAtlas(manifests.filter(world => ids.includes(world.id)), {
          matching, seed, start: ids.includes(explicitStart) ? explicitStart : null,
        });
        saved = { ...previous, atlasStart: explicitStart, worldId: previousAtlas.worldAt(previous.position.i, previous.position.j).id };
      }
    }
  }

  const starters = START_WORLDS.filter(id => manifests.some(world => world.id === id));
  const returning = Boolean(saved || visited.all().length);
  const start = explicitStart || (returning ? saved?.atlasStart ?? null
    : !idsOnly && starters.length ? starters[Math.floor(random() * starters.length)] : null);
  const atlas = createAtlas(manifests, { matching, seed, start: manifests.some(world => world.id === start) ? start : null });
  const hasExplicitPose = ['start', 'i', 'j', 'u', 'v', 'heading', 'pitch', 'lift'].some(name => query.has(name));

  return {
    atlas, visited, savedPlayer: hasExplicitPose ? null : restorePosition(saved, atlas),
    save(state) {
      const { i, j } = state.position;
      const worldId = atlas.worldAt(i, j).id;
      visited.add(worldId, i, j);
      writePlayerState(storage, playerKey, { ...state, atlasStart: start, worldId });
    },
  };
}
