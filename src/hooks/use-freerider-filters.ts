import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { foldText } from '@/lib/freerider';
import {
  readLocationFilters,
  writeLocationFilters,
  type LocationFilters,
} from '@/lib/freerider-storage';

const EMPTY_FILTERS: LocationFilters = {
  from: '',
  to: '',
  fromLocations: [],
  toLocations: [],
};

/** Persisted Freerider route-list filter. Listener rules are stored separately. */
export function useFreeriderFilters() {
  const [filters, setFilters] = useState<LocationFilters>(EMPTY_FILTERS);
  const [ready, setReady] = useState(false);
  const mounted = useRef(true);

  const reload = useCallback(async () => {
    const stored = await readLocationFilters();
    if (!mounted.current) return;
    setFilters(stored);
    setReady(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      mounted.current = true;
      void reload();
      return () => {
        mounted.current = false;
      };
    }, [reload]),
  );

  useEffect(() => {
    if (ready) void writeLocationFilters(filters);
  }, [filters, ready]);

  const setFromQuery = useCallback(
    (from: string) => setFilters((current) => ({ ...current, from })),
    [],
  );
  const setToQuery = useCallback(
    (to: string) => setFilters((current) => ({ ...current, to })),
    [],
  );

  const toggleLocation = useCallback(
    (field: 'fromLocations' | 'toLocations', name: string) => {
      setFilters((current) => {
        const values = current[field];
        const exists = values.some((value) => foldText(value) === foldText(name));
        return {
          ...current,
          [field]: exists
            ? values.filter((value) => foldText(value) !== foldText(name))
            : [...values, name],
        };
      });
    },
    [],
  );

  const toggleFromLocation = useCallback(
    (name: string) => toggleLocation('fromLocations', name),
    [toggleLocation],
  );
  const toggleToLocation = useCallback(
    (name: string) => toggleLocation('toLocations', name),
    [toggleLocation],
  );

  const clearLocations = useCallback(() => setFilters(EMPTY_FILTERS), []);

  return {
    fromQuery: filters.from,
    setFromQuery,
    toQuery: filters.to,
    setToQuery,
    fromLocations: filters.fromLocations,
    toLocations: filters.toLocations,
    toggleFromLocation,
    toggleToLocation,
    clearLocations,
  };
}
