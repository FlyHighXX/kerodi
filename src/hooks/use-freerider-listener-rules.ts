import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import type { FreeriderListenerRule } from '@/lib/freerider';
import {
  makeListenerRuleId,
  readListenerRules,
  writeListenerRules,
} from '@/lib/freerider-storage';

/** Saved listener rules. These do not affect the route list filters. */
export function useFreeriderListenerRules() {
  const [rules, setRulesState] = useState<FreeriderListenerRule[]>([]);
  const [ready, setReady] = useState(false);
  const mounted = useRef(true);

  const reload = useCallback(async () => {
    const stored = await readListenerRules();
    if (!mounted.current) return;
    setRulesState(stored);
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

  const setRules = useCallback(
    (next: FreeriderListenerRule[]) => {
      setRulesState(next);
      if (ready) void writeListenerRules(next);
    },
    [ready],
  );

  const addRule = useCallback(() => {
    const id = makeListenerRuleId();
    setRules([...rules, { id, from: '', to: '' }]);
    return id;
  }, [rules, setRules]);

  return { rules, ready, setRules, addRule };
}
