import { useEffect, useRef } from "react";

/** Refresh committed snapshots after sync without replacing an open editor's draft. */
export function useLanRefresh<T>(
  read: () => Promise<T>,
  apply: (value: T) => void,
  blocked = false,
  scope: unknown = null,
) {
  const latest = useRef({ read, apply, blocked });
  latest.current = { read, apply, blocked };
  const pending = useRef(false);
  const sequence = useRef(0);
  const previousScope = useRef(scope);
  if (!Object.is(previousScope.current, scope)) {
    previousScope.current = scope;
    ++sequence.current;
    pending.current = false;
  }
  useEffect(() => {
    let active = true;
    let reading = false;
    const update = async () => {
      if (reading || !pending.current || latest.current.blocked) return;
      reading = true;
      pending.current = false;
      const token = sequence.current;
      try {
        const value = await latest.current.read();
        if (active && token === sequence.current) {
          if (latest.current.blocked) pending.current = true;
          else latest.current.apply(value);
        }
      } catch {
        if (active && token === sequence.current) pending.current = true;
      } finally {
        reading = false;
      }
    };
    const request = () => {
      pending.current = true;
      void update();
    };
    window.addEventListener("praxis-lan-sync", request);
    const timer = setInterval(() => void update(), 1000);
    return () => {
      active = false;
      ++sequence.current;
      clearInterval(timer);
      window.removeEventListener("praxis-lan-sync", request);
    };
  }, []);
}
