/**
 * A Map that cannot be changed by callers. `Object.freeze` does not stop
 * `Map.prototype.set`, so the mutating methods are replaced.
 */
export function frozenMap<K, V>(entries: ReadonlyArray<readonly [K, V]>): ReadonlyMap<K, V> {
  const map = new Map(entries)
  const refuse = (): never => {
    throw new TypeError('coretax-xml: reference data is read-only.')
  }
  map.set = refuse
  map.delete = refuse
  map.clear = refuse
  return Object.freeze(map)
}
