// The shape of /api/state, and one helper for every button.
import { useCallback, useEffect, useState } from "react";

type Count = { ok: number; failed: number };
type Counts = { files: Count; app: Count; orders: Count };
export type Phase = { name: string; startedAt: number; counts: Counts; cache: Record<string, number> };

export type State = {
  settings: { algorithm: string; canary: number; fault: string; slowServer: boolean; running: boolean; level: string };
  health: Record<string, "healthy" | "unhealthy">;
  originUp: boolean;
  mesh: { retries: number; retriesThatHelped: number; timeouts: number; mutualTlsHandshakes: number } | null;
  events: { at: number; tag: string; text: string }[];
  demo: {
    running: boolean;
    step: string;
    error: string | null;
    report: { appKill: Phase; secondsToRemove: number; originStop: Phase } | null;
  };
  stats: {
    requestsPerSecond: number;
    totals: Counts;
    phase: Phase | null;
    files: {
      cache: Record<string, number>;
      hitRate: number | null;
      byEdge: Record<string, number>;
      medianHitMs: number | null;
      medianMissMs: number | null;
    };
    app: {
      byServer: Record<string, number>;
      history: Record<string, number>[];
      sameServerPercent: number | null;
      medianMs: number | null;
    };
    orders: { byVersion: Record<string, number>; canaryPercent: number | null };
  };
};

export type Press = (path: string, body?: object) => Promise<any>;

export function useSystem() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/state");
      setState(await response.json());
      setError((old) => (old === "offline" ? null : old));
    } catch {
      setError("offline");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, [refresh]);

  const press: Press = async (path, body = {}) => {
    try {
      const response = await fetch(`/api/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      setError(response.ok ? null : result.error);
      await refresh();
      return response.ok ? result : null;
    } catch {
      setError("offline");
      return null;
    }
  };

  return { state, error, press };
}
