import {
  generateValidatedMap,
  type MapSize,
  type MapSnapshotV25,
} from "@diplomacy-chess/game-core";

export class MapPreviewCache {
  private readonly maxEntries: number;
  private readonly cache = new Map<string, MapSnapshotV25>();

  constructor(maxEntries: number = 64) {
    this.maxEntries = maxEntries;
  }

  public getOrGenerate(mapSize: MapSize, seed: number): MapSnapshotV25 {
    const key = `${mapSize}:${seed}`;
    const existing = this.cache.get(key);
    if (existing) {
      // Refresh LRU position
      this.cache.delete(key);
      this.cache.set(key, existing);
      return existing;
    }

    const generated = generateValidatedMap(mapSize, seed);
    if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, generated);
    return generated;
  }
}
