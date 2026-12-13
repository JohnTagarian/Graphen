import {useCallback, useEffect, useState} from 'react';
import {api} from '../../api';

export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

/** GET a catalog path; late responses for an older path or attempt are dropped. `null` skips the request. */
export function useRead<T>(path: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{key: string; data?: T; error?: string}>();
  const key = path === null ? '' : `${attempt}|${path}`;
  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    const {signal} = controller;
    api.request<T>(path, {signal}).then(
      data => { if (!signal.aborted) setResult({key, data}); },
      error => { if (!signal.aborted) setResult({key, error: errorText(error)}); },
    );
    return () => controller.abort();
  }, [path, key]);
  const current = result?.key === key ? result : undefined;
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  return {data: current?.data, error: current?.error, loading: path !== null && !current, retry};
}

/** Build a query string, dropping empty values. */
export function query(params: Record<string, string | number | null | undefined>) {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value !== '' && value != null) search.set(name, String(value));
  return search.toString();
}
