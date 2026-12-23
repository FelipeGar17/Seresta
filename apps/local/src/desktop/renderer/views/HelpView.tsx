import { IconDownload, IconRefresh, IconSparkles, IconTerminal2 } from '@tabler/icons-preact';
import { useState } from 'preact/hooks';
import { api, errorMessage } from '../api.js';
import type { DiagnosticEvent } from '../api.js';
import { SerestaCompanion } from '../components/SerestaCompanion.js';
import { notify } from '../notify.js';

export interface HelpViewProps {
  events: DiagnosticEvent[];
  onRefresh(): Promise<void>;
  onStartTour(): void;
}

type LevelFilter = 'all' | 'warning' | 'error';

export function HelpView(props: HelpViewProps) {
  const [filter, setFilter] = useState<LevelFilter>('all');
  const [busy, setBusy] = useState<'refresh' | 'export' | null>(null);

  const filteredEvents = props.events.filter((ev) => {
    if (filter === 'all') return true;
    if (filter === 'warning') return ev.level === 'warning' || ev.level === 'error';
    return ev.level === 'error';
  });

  async function handleRefresh(): Promise<void> {
    if (busy) return;
    setBusy('refresh');
    try {
      await props.onRefresh();
      notify.info('Diagnóstico actualizado', 'Se cargaron los eventos más recientes.');
    } catch (error) {
      notify.error('No se pudo actualizar el diagnóstico', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleExport(): Promise<void> {
    if (busy) return;
    setBusy('export');
    try {
      const result = await api.exportDiagnostics();
      if (result.saved) {
        notify.success(
          'Diagnóstico exportado',
          `Archivo guardado como ${result.filePath ?? 'diagnóstico JSON'}. No contiene datos de clientes.`,
        );
      } else {
        notify.info('Exportación cancelada', 'No se guardó ningún archivo.');
      }
    } catch (error) {
      notify.error('No se pudo exportar el diagnóstico', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div class="view-container">
      <header class="view-header">
        <div>
          <h1 class="view-title">Ayuda y diagnóstico</h1>
          <p class="view-subtitle">
            Respuestas rápidas sobre el funcionamiento diario y registro técnico seguro para soporte.
          </p>
        </div>
        <button type="button" class="btn btn-primary" onClick={props.onStartTour}>
          <IconSparkles size={17} aria-hidden="true" />
          Recorrido guiado
        </button>
      </header>

      <SerestaCompanion section="help" onStartTour={props.onStartTour} />

      <section class="help-grid" aria-label="Preguntas frecuentes">
        <article class="help-card">
          <h3>¿Qué pasa si marco «Hoy no trabaja» o «Cerrar hoy»?</h3>
          <p>
            Seresta bloquea nuevas reservas para la fecha de hoy inmediatamente. Las citas futuras de otros días siguen funcionando con normalidad.
          </p>
        </article>

        <article class="help-card">
          <h3>¿Se borran citas si desactivo a alguien del equipo?</h3>
          <p>
            No. Desactivar a una persona del equipo es una baja segura: deja de ofrecerse para nuevas citas, pero conserva su historial y su calendario de Google.
          </p>
        </article>

        <article class="help-card">
          <h3>¿El diagnóstico incluye chats o teléfonos?</h3>
          <p>
            Nunca. El archivo exportado solo guarda estados técnicos y marcas de tiempo para ayudar a resolver problemas sin exponer a tus clientes.
          </p>
        </article>
      </section>

      <section class="surface-card" data-tour="help-console">
        <div class="surface-card-header">
          <div class="btn-row">
            <IconTerminal2 size={20} aria-hidden="true" />
            <h2 class="surface-card-title">Registro técnico ({filteredEvents.length})</h2>
          </div>

          <div class="btn-row">
            <div class="subtabs" role="group" aria-label="Filtrar eventos">
              <button
                type="button"
                class={`subtab-btn ${filter === 'all' ? 'is-active' : ''}`}
                onClick={() => setFilter('all')}
              >
                Todos
              </button>
              <button
                type="button"
                class={`subtab-btn ${filter === 'warning' ? 'is-active' : ''}`}
                onClick={() => setFilter('warning')}
              >
                Avisos y errores
              </button>
              <button
                type="button"
                class={`subtab-btn ${filter === 'error' ? 'is-active' : ''}`}
                onClick={() => setFilter('error')}
              >
                Solo errores
              </button>
            </div>

            <button
              type="button"
              class="btn btn-sm"
              disabled={busy !== null}
              onClick={() => void handleRefresh()}
            >
              <IconRefresh size={15} aria-hidden="true" />
              Actualizar
            </button>

            <button
              type="button"
              class="btn btn-sm btn-primary"
              disabled={busy !== null}
              onClick={() => void handleExport()}
            >
              <IconDownload size={15} aria-hidden="true" />
              {busy === 'export' ? 'Exportando…' : 'Exportar JSON'}
            </button>
          </div>
        </div>

        <div class="surface-card-body">
          <div class="console-log-list">
            {filteredEvents.length === 0 ? (
              <div class="text-muted">No hay eventos para este filtro.</div>
            ) : (
              filteredEvents.map((ev, idx) => {
                const formattedTime = new Date(ev.time).toLocaleString('es-CO', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                });
                return (
                  <div key={`${ev.time}-${idx}`} class={`console-log-item level-${ev.level}`}>
                    [{ev.level.toUpperCase()}] {formattedTime} · {ev.message}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
