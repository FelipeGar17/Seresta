import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, errorMessage } from './api.js';
import type { ConfigStatus, DesktopStatusSnapshot, DiagnosticEvent } from './api.js';
import { isObject } from './config-model.js';
import type { JsonObject } from './config-model.js';

export function useRuntimeStatus(): DesktopStatusSnapshot | null {
  const [status, setStatus] = useState<DesktopStatusSnapshot | null>(null);
  useEffect(() => {
    let active = true;
    void api.getStatus().then((initial) => {
      if (active) setStatus(initial);
    });
    const unsubscribe = api.onStatus(setStatus);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return status;
}

export interface BusinessConfigState {
  config: JsonObject | undefined;
  status: ConfigStatus | undefined;
  loadError: string | undefined;
  loading: boolean;
  reload(): Promise<void>;
  /** Guarda el borrador completo; lanza un Error con el motivo si no es válido. */
  save(next: JsonObject): Promise<void>;
}

export function useBusinessConfig(): BusinessConfigState {
  const [config, setConfig] = useState<JsonObject | undefined>(undefined);
  const [status, setStatus] = useState<ConfigStatus | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [nextStatus, loaded] = await Promise.all([api.getConfigStatus(), api.loadConfig()]);
      setStatus(nextStatus);
      setConfig(loaded.exists && isObject(loaded.config) ? loaded.config : undefined);
      setLoadError(loaded.error);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  const save = useCallback(
    async (next: JsonObject) => {
      const result = await api.saveConfig(next);
      if (!result.valid) throw new Error(result.error ?? 'La configuración no es válida.');
      await reload();
    },
    [reload],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  return { config, status, loadError, loading, reload, save };
}

/** Eventos de diagnóstico; se actualizan cada vez que cambia el estado del runtime. */
export function useDiagnosticEvents(trigger: unknown): { events: DiagnosticEvent[]; refresh(): Promise<void> } {
  const [events, setEvents] = useState<DiagnosticEvent[]>([]);
  const refresh = useCallback(async () => {
    const result = await api.getDiagnostics();
    setEvents(result.events);
  }, []);
  useEffect(() => {
    refresh().catch((error: unknown) => {
      // El diagnóstico es informativo: registrar sin bloquear la interfaz.
      console.warn('No se pudo leer el diagnóstico:', errorMessage(error));
    });
  }, [trigger, refresh]);
  return { events, refresh };
}
