import {
  IconBrandWhatsapp,
  IconCalendar,
  IconCalendarPlus,
  IconExternalLink,
  IconInbox,
  IconPlugConnected,
  IconPlugOff,
  IconRefresh,
} from '@tabler/icons-preact';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, errorMessage } from '../api.js';
import type { DesktopStatusSnapshot } from '../api.js';
import { GoogleCalendarAuthGuide, WhatsAppQrStepsGuide } from '../components/ConnectionGuides.js';
import { QrBanner } from '../components/QrBanner.js';
import { SerestaCompanion } from '../components/SerestaCompanion.js';
import {
  calendarLink,
  readBarbers,
  readBusinessType,
  readCustomStaffLabel,
  readMainCalendarId,
  readTimeZone,
  todayInTimeZone,
} from '../config-model.js';
import type { JsonObject } from '../config-model.js';
import { staffPluralLabel, staffSingularLabel } from '../business-profile-ui.js';
import { confirmAction, notify, openExternalCalendar } from '../notify.js';
import { toneForComponent } from '../status-copy.js';

export interface ConnectionsViewProps {
  status: DesktopStatusSnapshot;
  config: JsonObject | undefined;
  onReloadConfig(): Promise<void>;
  onStartTour(): void;
  onCelebrate(title: string, subtitle: string): void;
}

export function ConnectionsView(props: ConnectionsViewProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [googleConnected, setGoogleConnected] = useState<boolean | null>(null);

  const mainCalendarId = readMainCalendarId(props.config) ?? props.status.calendarId;
  const mainCalUrl = calendarLink({ calendarId: mainCalendarId });
  const todayIso = todayInTimeZone(readTimeZone(props.config));
  const barbers = readBarbers(props.config, todayIso);
  const missingCalendarsCount = barbers.filter((b) => b.active && !b.calendarId).length;
  const staffLabels = {
    businessType: readBusinessType(props.config),
    ...readCustomStaffLabel(props.config),
  };
  const staffSingularLower = staffSingularLabel(staffLabels).toLocaleLowerCase('es-CO');
  const staffPluralLower = staffPluralLabel(staffLabels).toLocaleLowerCase('es-CO');

  const refreshGoogleAuth = useCallback(async () => {
    try {
      if (typeof api.getGoogleAuthStatus === 'function') {
        const auth = await api.getGoogleAuthStatus();
        setGoogleConnected(auth.connected);
      }
    } catch {
      // Informativo; no bloquear vista si aún no hay credenciales locales.
    }
  }, []);

  useEffect(() => {
    void refreshGoogleAuth();
  }, [refreshGoogleAuth, props.status]);

  async function handleRetry(): Promise<void> {
    if (busy) return;
    setBusy('retry');
    try {
      notify.info('Reconectando servicios…', 'Seresta está reiniciando WhatsApp y Google Calendar.');
      await api.retryRuntime();
    } catch (error) {
      notify.error('No se pudo reconectar', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleConnectGoogle(): Promise<void> {
    if (busy) return;
    setBusy('connect-google');
    try {
      notify.info(
        'Abriendo autorización de Google…',
        'Completa el inicio de sesión en tu navegador y acepta el permiso de Google Calendar.',
      );
      if (typeof api.connectGoogle === 'function') {
        await api.connectGoogle();
      } else {
        await api.requestCalendarReauth();
      }
      await refreshGoogleAuth();
      props.onCelebrate(
        '¡Google Calendar conectado!',
        'Ya tengo permiso para gestionar las agendas de tu negocio.',
      );
      notify.success(
        'Cuenta de Google autorizada',
        'Google Calendar quedó conectado. Ya puedes crear calendarios o iniciar Seresta.',
      );
    } catch (error) {
      notify.error('No se completó la autorización de Google', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleDisconnectGoogle(): Promise<void> {
    if (busy) return;
    const confirmed = await confirmAction({
      title: '¿Desconectar la cuenta de Google Calendar?',
      text: 'Seresta se detendrá, revocará el permiso guardado en este equipo y NO podrá consultar ni agendar citas hasta que vuelvas a conectar una cuenta. Tus calendarios y eventos en Google NO se borran.',
      confirmText: 'Sí, desconectar cuenta',
      cancelText: 'Cancelar',
      tone: 'danger',
    });
    if (!confirmed) return;

    setBusy('disconnect-google');
    try {
      await api.disconnectGoogle();
      await refreshGoogleAuth();
      notify.warning(
        'Cuenta de Google desconectada',
        'Se eliminó el acceso local. Conecta una cuenta cuando quieras volver a agendar.',
      );
    } catch (error) {
      notify.error('No se pudo desconectar Google Calendar', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleEnsureCalendars(): Promise<void> {
    if (busy) return;
    setBusy('ensure');
    try {
      notify.info('Verificando calendarios…', 'Conectando con Google Calendar para crear los que falten.');
      const result = await api.ensureBarberCalendars();
      await props.onReloadConfig();
      if (result.ok) {
        if (result.createdCount > 0) {
          notify.success(
            `Se crearon ${result.createdCount} calendario(s)`,
            'Quedaron vinculados y guardados en tu configuración.',
          );
        } else if (result.updated) {
          notify.success(
            'Enlaces de calendario actualizados',
            `Todo el equipo (${staffPluralLower}) tiene su calendario al día.`,
          );
        } else {
          notify.info(
            'Todo está completo',
            'Ninguna persona del equipo tenía calendarios pendientes por crear.',
          );
        }
      } else {
        const detail = result.errors.map((e) => `${e.barberId}: ${e.message}`).join(' · ');
        notify.error(result.error ?? 'Algunos calendarios fallaron', detail || undefined);
      }
    } catch (error) {
      notify.error('No se pudieron crear los calendarios', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  const wa = props.status.components.whatsapp;
  const cal = props.status.components.calendar;
  const inbox = props.status.components.inbox;

  return (
    <div class="view-container">
      <header class="view-header">
        <div>
          <h1 class="view-title">Conexiones</h1>
          <p class="view-subtitle">
            Estado detallado de WhatsApp, Google Calendar y la bandeja local de mensajes.
          </p>
        </div>
        <button
          type="button"
          class="btn"
          disabled={busy !== null}
          onClick={() => void handleRetry()}
        >
          <IconRefresh size={17} aria-hidden="true" />
          {busy === 'retry' ? 'Reconectando…' : 'Reintentar conexión'}
        </button>
      </header>

      <SerestaCompanion section="connections" onStartTour={props.onStartTour} />

      {props.status.whatsappQrDataUrl && <QrBanner qrDataUrl={props.status.whatsappQrDataUrl} />}

      {/* WhatsApp */}
      <section class="surface-card" data-tour="conn-whatsapp">
        <div class="surface-card-header">
          <div class="btn-row">
            <IconBrandWhatsapp size={22} aria-hidden="true" />
            <h2 class="surface-card-title">WhatsApp del negocio</h2>
          </div>
          <span class={`status-pill tone-${toneForComponent(wa.state)}`}>{wa.label}</span>
        </div>
        <div class="surface-card-body connection-detail-card">
          <p>{wa.detail}</p>
          <p class="field-hint">
            La sesión se guarda únicamente en este computador. Si cambias de teléfono o cierras la sesión desde el celular, aquí aparecerá un nuevo código QR.
          </p>
          <details class="advanced-details">
            <summary>¿Cómo escaneo el código QR desde mi celular paso a paso?</summary>
            <div class="advanced-details-body">
              <WhatsAppQrStepsGuide />
            </div>
          </details>
          {wa.action === 'retry' && (
            <div class="btn-row">
              <button
                type="button"
                class="btn btn-warning-solid"
                disabled={busy !== null}
                onClick={() => void handleRetry()}
              >
                {wa.actionLabel ?? 'Reintentar WhatsApp'}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Google Calendar */}
      <section class="surface-card" data-tour="conn-calendar">
        <div class="surface-card-header">
          <div class="btn-row">
            <IconCalendar size={22} aria-hidden="true" />
            <h2 class="surface-card-title">Google Calendar</h2>
          </div>
          <div class="btn-row">
            {googleConnected !== null && (
              <span class={`status-pill ${googleConnected ? 'tone-success' : 'tone-warning'}`}>
                {googleConnected ? 'Cuenta autorizada' : 'Sin cuenta autorizada'}
              </span>
            )}
            <span class={`status-pill tone-${toneForComponent(cal.state)}`}>{cal.label}</span>
          </div>
        </div>
        <div class="surface-card-body connection-detail-card">
          <p>{cal.detail}</p>
          <p class="field-hint">
            Seresta solicita permiso de Google Calendar únicamente para crear los calendarios de tu equipo, compartirlos con su correo y consultar/registrar citas. La autorización se abre siempre en tu navegador seguro.
          </p>
          <details class="advanced-details">
            <summary>¿Qué pasos debo seguir en el navegador al conectar mi Gmail?</summary>
            <div class="advanced-details-body">
              <GoogleCalendarAuthGuide compact />
            </div>
          </details>
          {missingCalendarsCount > 0 && (
            <p class="text-warn">
              Hay {missingCalendarsCount} {missingCalendarsCount === 1 ? staffSingularLower : staffPluralLower} en estado activo sin calendario individual creado todavía.
            </p>
          )}
          <div class="btn-row">
            <button
              type="button"
              class="btn btn-primary"
              disabled={busy !== null}
              onClick={() => void handleConnectGoogle()}
            >
              <IconPlugConnected size={17} aria-hidden="true" />
              {busy === 'connect-google'
                ? 'Esperando autorización…'
                : googleConnected
                  ? 'Reconectar cuenta de Google'
                  : 'Conectar Google Calendar'}
            </button>

            <button
              type="button"
              class="btn"
              disabled={busy !== null}
              onClick={() => void handleEnsureCalendars()}
            >
              <IconCalendarPlus size={17} aria-hidden="true" />
              {busy === 'ensure' ? 'Creando calendarios…' : 'Crear calendarios faltantes'}
            </button>

            <button
              type="button"
              class="btn"
              disabled={busy !== null}
              onClick={() => openExternalCalendar(mainCalUrl, 'tu negocio')}
            >
              <IconExternalLink size={17} aria-hidden="true" />
              Abrir Google Calendar
            </button>

            {googleConnected && typeof api.disconnectGoogle === 'function' && (
              <button
                type="button"
                class="btn btn-danger-ghost"
                disabled={busy !== null}
                onClick={() => void handleDisconnectGoogle()}
              >
                <IconPlugOff size={17} aria-hidden="true" />
                {busy === 'disconnect-google' ? 'Desconectando…' : 'Desconectar'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Bandeja local SQLite */}
      <section class="surface-card">
        <div class="surface-card-header">
          <div class="btn-row">
            <IconInbox size={22} aria-hidden="true" />
            <h2 class="surface-card-title">Bandeja segura de mensajes</h2>
          </div>
          <span class={`status-pill tone-${toneForComponent(inbox.state)}`}>{inbox.label}</span>
        </div>
        <div class="surface-card-body connection-detail-card">
          <p>{inbox.detail}</p>
          <p class="field-hint">
            Cada mensaje entrante se guarda primero en la base de datos local de este equipo para atender en orden y evitar perder conversaciones ante microcortes.
          </p>
        </div>
      </section>
    </div>
  );
}
