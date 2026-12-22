"use client";
// Run state hooks: active run persistence, polling, and SSE event streaming.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { AgentEvent, RunDetail, RunSummary } from "./types";

const ACTIVE_RUN_KEY = "evolve.activeRun";

export function getActiveRunId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ACTIVE_RUN_KEY);
}

export function setActiveRunId(id: string | null) {
  if (typeof window === "undefined") return;
  if (id) window.localStorage.setItem(ACTIVE_RUN_KEY, id);
  else window.localStorage.removeItem(ACTIVE_RUN_KEY);
  window.dispatchEvent(new Event("evolve.activeRunChanged"));
}

/** Poll run list periodically. */
export function useRuns(pollMs = 5000): { runs: RunSummary[]; loading: boolean; refresh: () => void } {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(() => {
    api.listRuns().then(setRuns).catch(() => {}).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, pollMs);
    return () => clearInterval(t);
  }, [refresh, pollMs]);
  return { runs, loading, refresh };
}

/** Poll a single run's detail. */
export function useRun(runId: string | null, pollMs = 2500): { run: RunDetail | null; refresh: () => void } {
  const [run, setRun] = useState<RunDetail | null>(null);
  const refresh = useCallback(() => {
    if (!runId) return;
    api.getRun(runId).then(setRun).catch(() => {});
  }, [runId]);
  useEffect(() => {
    if (!runId) return;
    refresh();
    const t = setInterval(refresh, pollMs);
    return () => clearInterval(t);
  }, [runId, refresh, pollMs]);
  return { run, refresh };
}

/** Live SSE agent-event stream with graceful fallback to polling. */
export function useRunEvents(runId: string | null, max = 200): {
  events: AgentEvent[];
  connected: boolean;
  lastId: number;
} {
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [lastId, setLastId] = useState(0);
  const lastIdRef = useRef(0);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    let es: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const push = (incoming: AgentEvent[]) => {
      if (!incoming.length || cancelled) return;
      setEvents((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        const merged = [...prev, ...incoming.filter((e) => !seen.has(e.id))];
        return merged.slice(-max);
      });
      const last = incoming[incoming.length - 1];
      if (last.id > lastIdRef.current) {
        lastIdRef.current = last.id;
        setLastId(last.id);
      }
    };

    const startPolling = () => {
      if (pollTimer || cancelled) return;
      setConnected(false);
      pollTimer = setInterval(async () => {
        try {
          const res = await fetch(`/api/runs/${runId}/events?after=${lastIdRef.current}&format=json`, {
            cache: "no-store",
          });
          if (!res.ok) return;
          const text = await res.text();
          const rows = text.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
          push(rows);
        } catch {
          /* keep polling */
        }
      }, 1500);
    };

    const connect = () => {
      if (cancelled) return;
      try {
        es = new EventSource(`/api/runs/${runId}/events?after=${lastIdRef.current}`);
        es.onopen = () => setConnected(true);
        es.onmessage = (m) => {
          try {
            const ev = JSON.parse(m.data) as AgentEvent;
            push([ev]);
          } catch {
            /* ignore */
          }
        };
        es.addEventListener("end", () => {
          es?.close();
          // stream ended: run finished — do a final poll burst
          setConnected(false);
        });
        es.onerror = () => {
          es?.close();
          es = null;
          setConnected(false);
          // fallback to polling and retry SSE later
          startPolling();
          retryTimer = setTimeout(() => {
            if (pollTimer) {
              clearInterval(pollTimer);
              pollTimer = null;
            }
            connect();
          }, 4000);
        };
      } catch {
        startPolling();
      }
    };

    connect();
    return () => {
      cancelled = true;
      es?.close();
      if (pollTimer) clearInterval(pollTimer);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [runId, max]);

  return { events, connected, lastId };
}

/** Run list joined with localStorage active run. */
export function useActiveRun(): {
  activeId: string | null;
  setActive: (id: string | null) => void;
  runs: RunSummary[];
  loading: boolean;
  refresh: () => void;
} {
  const [activeId, setActiveState] = useState<string | null>(null);
  const { runs, loading, refresh } = useRuns();

  useEffect(() => {
    const sync = () => setActiveState(getActiveRunId());
    sync();
    window.addEventListener("evolve.activeRunChanged", sync);
    return () => window.removeEventListener("evolve.activeRunChanged", sync);
  }, []);

  // auto-select: active local -> latest interesting run
  useEffect(() => {
    if (activeId && runs.some((r) => r.run_id === activeId)) return;
    const interesting =
      runs.find((r) => r.status === "running") ??
      runs.find((r) => r.status === "completed") ??
      runs[0];
    if (interesting) setActiveRunId(interesting.run_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runs]);

  const setActive = useCallback((id: string | null) => {
    setActiveRunId(id);
    setActiveState(id);
  }, []);

  return { activeId, setActive, runs, loading, refresh };
}
