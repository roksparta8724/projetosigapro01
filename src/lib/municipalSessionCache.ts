import {useSyncExternalStore} from "react";

/** Only module-level, in-memory caches. Never retain a component or a user here. */
const caches = new Set<{clear(): void}>();
let generation = 0;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useMunicipalSessionGeneration() {
  return useSyncExternalStore(subscribe, municipalSessionGeneration, municipalSessionGeneration);
}

export function municipalSessionMap<T>() {
  const cache = new Map<string, T>();
  caches.add(cache);
  return cache;
}

export function municipalSessionGeneration() {
  return generation;
}

export function clearMunicipalSessionCaches() {
  generation++;
  for (const cache of caches) cache.clear();
  for (const notify of listeners) notify();
}
