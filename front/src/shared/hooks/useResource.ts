/** 按明确查询键管理异步数据，取消过期请求，避免切换版本后显示旧批次结果。 */
import { useCallback, useEffect, useRef, useState } from 'react';

export function useResource<T>(key: string | null, loader: (signal: AbortSignal) => Promise<T>) {
  const latestLoader = useRef(loader);
  latestLoader.current = loader;
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string | null; data?: T; error?: Error; loading: boolean }>({ key: null, loading: false });
  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    setState(old => ({ key, data: old.key === key ? old.data : undefined, loading: true }));
    latestLoader.current(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data, loading: false });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ key, error: error instanceof Error ? error : new Error(String(error)), loading: false });
    });
    return () => controller.abort();
  }, [key, revision]);
  const retry = useCallback(() => setRevision(value => value + 1), []);
  // 键变化时立即隐藏旧数据，不等待 effect 清理后才更新界面。
  if (key === null) return { data: undefined, error: undefined, loading: false, retry };
  return { ...(state.key === key ? state : { data: undefined, error: undefined, loading: true }), retry };
}

export function useCursorPage() {
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [index, setIndex] = useState(0);
  return {
    cursor: cursors[index], index,
    next(cursor: string) { setCursors(old => [...old.slice(0, index + 1), cursor]); setIndex(index + 1); },
    previous() { setIndex(old => Math.max(0, old - 1)); },
  };
}
