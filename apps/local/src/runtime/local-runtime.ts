import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadBusinessConfig } from '../../../../packages/core/src/config/load-config.js';
import {
  CalendarAccessError,
  GoogleCalendarConnector,
  checkBarberCalendars,
  type CalendarMetadataReader,
} from '../connectors/google-calendar/google-calendar-connector.js';
import { resolveGoogleCalendarAuthPaths } from '../connectors/google-calendar/google-calendar-auth.js';
import type { WhatsAppConnector } from '../../../../packages/core/src/messaging/whatsapp-connector.js';
import { WhatsAppWebConnector } from '../connectors/whatsapp/whatsapp-web-connector.js';
import { ConversationCoordinator } from '../../../../packages/core/src/conversation/coordinator.js';
import { IncomingMessageProcessor } from '../../../../packages/core/src/messaging/incoming-message-processor.js';
import {
  purgeCancelledReservations,
  purgeStalePendingReservations,
} from '../../../../packages/core/src/reservations/reservation-retention.js';
import { openSqliteStorage, type SqliteStorage } from '../storage/sqlite-storage.js';
import type { ConfiguracionNegocio } from '../../../../packages/core/src/types.js';
import { DEFAULT_APP_PATHS, resolveAppPaths, type AppPaths } from './app-paths.js';

function traceStartup(step: string): void {
  if (process.env.SERESTA_DEBUG_STARTUP !== '1') return;
  try {
    appendFileSync(
      join(process.cwd(), 'desktop-startup-trace.log'),
      `[${new Date().toISOString()}] ${step}\n`,
      'utf8',
    );
  } catch {
    // diagnóstico best-effort
  }
}

export type LocalRuntimeEvent =
  | { type: 'config-ok'; configPath: string; businessName: string }
  | { type: 'calendar-ok'; calendarId: string }
  | {
      type: 'calendar-missing';
      calendarId?: string;
      barberId?: string;
      barberName?: string;
      status?: number;
      reason?: string;
    }
  | { type: 'qr'; qr: string }
  | { type: 'ready' }
  | { type: 'disconnected'; reason: string }
  | { type: 'error'; error: Error; fatal?: boolean }
  | { type: 'started' }
  | { type: 'stopping'; reason: string }
  | { type: 'stopped' };

export interface LocalRuntimeDeps {
  loadBusiness?: (path: string) => ConfiguracionNegocio;
  createCalendar?: (paths: AppPaths) => Promise<Pick<GoogleCalendarConnector, 'listBusyAppointments' | 'createReservationEvent' | 'deleteReservationEvent'>>;
  openStorage?: (databasePath: string) => SqliteStorage;
  createWhatsApp?: (handlers: {
    onFatalError: (error: Error) => void;
    onQr: (qr: string) => void;
    onDisconnected: (reason: string) => void;
  }, paths: AppPaths) => WhatsAppConnector;
}

export interface LocalRuntimeOptions {
  paths?: Partial<AppPaths>;
  maintenanceIntervalMs?: number;
  deps?: LocalRuntimeDeps;
  onEvent?: (event: LocalRuntimeEvent) => void;
}

export interface LocalRuntime {
  start(): Promise<void>;
  stop(reason?: string): Promise<void>;
  getPaths(): AppPaths;
}

export const DEFAULT_MAINTENANCE_INTERVAL_MS = 20_000;

type CalendarLike = Pick<
  GoogleCalendarConnector,
  'listBusyAppointments' | 'createReservationEvent' | 'deleteReservationEvent'
>;

export interface MissingCalendarNotice {
  calendarId?: string;
  barberId?: string;
  barberName?: string;
  status?: number;
  reason?: string;
}

function buildMissingCalendarsMessage(missing: MissingCalendarNotice[]): string {
  const parts = missing.map((item) =>
    item.calendarId
      ? `${item.barberName ? `de "${item.barberName}"` : 'del negocio'} (${item.calendarId})`
      : `${item.barberName ? `de "${item.barberName}"` : 'del negocio'} (sin calendario vinculado)`,
  );
  const causes: string[] = [];
  if (missing.some((item) => !item.calendarId)) {
    causes.push('hay barberos activos sin calendario vinculado');
  }
  if (missing.some((item) => item.status === 403)) {
    causes.push('ya no hay acceso a algunos calendarios de Google');
  }
  if (missing.some((item) => item.calendarId && item.status !== 403)) {
    causes.push('algunos calendarios ya no existen en Google');
  }
  return `No se puede iniciar: ${causes.join('; ')}. Revisa: ${parts.join(', ')}. Crea uno nuevo o vincula uno existente desde «Barberos» antes de iniciar.`;
}

/**
 * Calendario que, además de operar, avisa cuando Google ya no lo encuentra.
 * La recreación no es automática: el dueño decide crear uno nuevo o vincular
 * otro existente desde la sección «Barberos» (política de baja segura).
 */
function wrapCalendarWithRecovery(
  calendar: CalendarLike,
  business: ConfiguracionNegocio,
  onMissing: (notice: MissingCalendarNotice) => void,
): CalendarLike {
  const describeMissing = (calendarId: string, error: CalendarAccessError): MissingCalendarNotice => {
    const barber = (business.barbers ?? []).find((b) => b.googleCalendarId === calendarId);
    return {
      calendarId: error.calendarId || calendarId,
      ...(barber ? { barberId: barber.id, barberName: barber.name } : {}),
      ...(error.status !== undefined ? { status: error.status } : {}),
      ...(error.reason ? { reason: error.reason } : {}),
    };
  };

  const run = async <T>(biz: ConfiguracionNegocio, op: () => Promise<T>): Promise<T> => {
    try {
      return await op();
    } catch (error) {
      if (error instanceof CalendarAccessError && (error.status === 404 || error.status === 410 || error.status === 403)) {
        onMissing(describeMissing(biz.googleCalendarId, error));
      }
      throw error;
    }
  };

  return {
    listBusyAppointments: (biz, from, to, excludeReservationId) =>
      run(biz, () => calendar.listBusyAppointments(biz, from, to, excludeReservationId)),
    createReservationEvent: (biz, reservation) =>
      run(biz, () => calendar.createReservationEvent(biz, reservation)),
    deleteReservationEvent: (biz, reservation) =>
      run(biz, () => calendar.deleteReservationEvent(biz, reservation)),
  };
}

export function createLocalRuntime(options: LocalRuntimeOptions = {}): LocalRuntime {
  const paths = resolveAppPaths(options.paths);
  const maintenanceIntervalMs = options.maintenanceIntervalMs ?? DEFAULT_MAINTENANCE_INTERVAL_MS;
  const emit = (event: LocalRuntimeEvent): void => {
    options.onEvent?.(event);
  };

  const loadBusiness = options.deps?.loadBusiness ?? loadBusinessConfig;
  const createCalendar = options.deps?.createCalendar ?? ((p: AppPaths) =>
    GoogleCalendarConnector.create(resolveGoogleCalendarAuthPaths(p.googleAuthDir)));
  const createStorage = options.deps?.openStorage ?? openSqliteStorage;
  const createWhatsApp = options.deps?.createWhatsApp ?? ((handlers, p: AppPaths) =>
    new WhatsAppWebConnector({
      authDataPath: p.whatsappAuthDataPath,
      ...(process.env.SERESTA_WHATSAPP_HEADLESS === '1'
        ? { headless: true }
        : process.env.SERESTA_WHATSAPP_HEADLESS === '0'
          ? { headless: false }
          : {}),
      onFatalError: handlers.onFatalError,
      onQr: handlers.onQr,
      onDisconnected: handlers.onDisconnected,
    }));

  let storage: SqliteStorage | undefined;
  let whatsapp: WhatsAppConnector | undefined;
  let processor: IncomingMessageProcessor | undefined;
  let maintenanceTimer: ReturnType<typeof setInterval> | undefined;
  let fatalErrorHandler: ((error: Error) => void) | undefined;
  let started = false;
  let stopping = false;

  const stop = async (reason = 'stop'): Promise<void> => {
    if (stopping) return;
    stopping = true;
    emit({ type: 'stopping', reason });
    if (maintenanceTimer) {
      clearInterval(maintenanceTimer);
      maintenanceTimer = undefined;
    }
    try {
      await whatsapp?.close();
    } finally {
      try {
        await processor?.waitForCurrentWork();
      } finally {
        storage?.close();
      }
    }
    started = false;
    storage = undefined;
    whatsapp = undefined;
    processor = undefined;
    emit({ type: 'stopped' });
  };

  const start = async (): Promise<void> => {
    if (started) return;
    stopping = false;
    traceStartup('start:begin');
    const business = loadBusiness(paths.businessConfigPath);
    traceStartup('start:config-loaded');
    emit({ type: 'config-ok', configPath: paths.businessConfigPath, businessName: business.name });
    traceStartup('start:calendar-create-before');
    const rawCalendar = await createCalendar(paths);
    const missingCalendars: MissingCalendarNotice[] = [];
    const reportedMissing = new Set<string>();
    const reportMissing = (notice: MissingCalendarNotice): void => {
      const key = `${notice.barberId ?? ''}|${notice.calendarId ?? ''}`;
      if (reportedMissing.has(key)) return;
      reportedMissing.add(key);
      missingCalendars.push(notice);
      emit({ type: 'calendar-missing', ...notice });
    };
    const calendar = wrapCalendarWithRecovery(rawCalendar, business, reportMissing);
    traceStartup('start:calendar-created');

    // Comprobar que cada calendario siga existiendo en Google y no solo que la
    // API de eventos responda: un calendario en papelera puede seguir
    // resolviendo por ID y operar por error. El dueño decide cómo reemplazarlo.
    const partialReader = rawCalendar as unknown as Partial<CalendarMetadataReader>;
    const metadataReader =
      typeof partialReader.getCalendarMetadata === 'function'
        ? (rawCalendar as unknown as CalendarMetadataReader)
        : undefined;
    const hasLinkedCalendar = (calendarId: string | undefined): calendarId is string =>
      Boolean(calendarId && calendarId.trim() && calendarId.trim() !== 'pending-calendar');

    const barbers = business.barbers ?? [];
    const activeBarbers = barbers.filter((b) => b.active);
    const barbersToCheck = activeBarbers.filter((b) => hasLinkedCalendar(b.googleCalendarId));
    for (const barber of activeBarbers) {
      if (!hasLinkedCalendar(barber.googleCalendarId)) {
        reportMissing({
          barberId: barber.id,
          barberName: barber.name,
          reason: 'Este barbero activo no tiene un calendario vinculado.',
        });
      }
    }
    if (barbers.length > 0 && activeBarbers.length === 0) {
      throw new Error(
        'No se puede iniciar: todos los barberos registrados están inactivos. Activa al menos uno en «Barberos» antes de iniciar.',
      );
    }
    if (metadataReader) {
      const checks = await checkBarberCalendars(metadataReader, business);
      for (const item of checks) {
        if (item.state === 'ok' || item.state === 'unlinked') continue;
        reportMissing({
          calendarId: item.calendarId,
          barberId: item.barberId,
          barberName: item.barberName,
          ...(item.state === 'forbidden' ? { status: 403 } : {}),
          ...(item.state === 'missing' ? { status: 404 } : {}),
          ...(item.message ? { reason: item.message } : {}),
        });
      }
      const businessCalendar = business.googleCalendarId?.trim();
      if (barbers.length === 0 && hasLinkedCalendar(businessCalendar)) {
        const metadata = await metadataReader.getCalendarMetadata(businessCalendar);
        if (!metadata) {
          reportMissing({
            calendarId: businessCalendar,
            status: 404,
            reason: 'Google ya no encuentra este calendario; puede haber sido eliminado.',
          });
        }
      }
    }

    const calendarCheckFrom = new Date();
    const calendarCheckTo = new Date(calendarCheckFrom.getTime() + 60_000);
    if (barbersToCheck.length > 0) {
      for (const barber of barbersToCheck) {
        try {
          await calendar.listBusyAppointments(
            { ...business, googleCalendarId: barber.googleCalendarId! },
            calendarCheckFrom,
            calendarCheckTo,
          );
        } catch (error) {
          if (error instanceof CalendarAccessError && (error.status === 404 || error.status === 410 || error.status === 403)) {
            // El calendario envolvente ya emitió el aviso con el barbero.
            continue;
          }
          throw error;
        }
      }
    } else if (barbers.length === 0 && hasLinkedCalendar(business.googleCalendarId)) {
      try {
        await calendar.listBusyAppointments(
          business,
          calendarCheckFrom,
          calendarCheckTo,
        );
      } catch (error) {
        if (!(error instanceof CalendarAccessError && (error.status === 404 || error.status === 410 || error.status === 403))) {
          throw error;
        }
      }
    } else if (missingCalendars.length === 0) {
      reportMissing({
        reason: 'El negocio aún no tiene un calendario de Google vinculado.',
      });
    }
    if (missingCalendars.length > 0) {
      throw new CalendarAccessError(
        buildMissingCalendarsMessage(missingCalendars),
        missingCalendars[0].calendarId ?? '',
        missingCalendars[0].status,
        missingCalendars[0].reason,
      );
    }
    traceStartup('start:calendar-check-ok');
    emit({ type: 'calendar-ok', calendarId: business.googleCalendarId });

    traceStartup('start:storage-open-before');
    storage = createStorage(paths.sqliteDatabasePath);
    storage.businessCatalog.syncFromBusinessConfig(business);
    traceStartup('start:storage-opened');

    const purgeStalePending = async (): Promise<void> => {
      const purged = await purgeStalePendingReservations(
        storage!.reservations,
        new Date(),
      );
      if (purged > 0) {
        console.log(`Reservas provisionales abandonadas depuradas: ${purged}.`);
      }
    };

    try {
      traceStartup('start:purge-before');
      const purgedReservations = await purgeCancelledReservations(
        storage.reservations,
        new Date(),
      );
      if (purgedReservations > 0) {
        console.log(`Citas canceladas antiguas depuradas: ${purgedReservations}.`);
      }
      await purgeStalePending();
      traceStartup('start:purge-done');

      const coordinator = new ConversationCoordinator(storage.conversations, {
        reservations: storage.reservations,
        calendar,
      });

      fatalErrorHandler = (error: Error): void => {
        emit({ type: 'error', error, fatal: true });
      };

      traceStartup('start:whatsapp-create-before');
      const connector = createWhatsApp(
        {
          onFatalError: (error) => fatalErrorHandler?.(error),
          onQr: (qr) => emit({ type: 'qr', qr }),
          onDisconnected: (reason) => emit({ type: 'disconnected', reason }),
        },
        paths,
      );
      whatsapp = connector;
      traceStartup('start:whatsapp-created');

      const messageProcessor = new IncomingMessageProcessor(
        storage.incomingMessages,
        coordinator,
        connector,
        business,
      );
      processor = messageProcessor;

      let maintenanceRunning = false;
      const runMaintenance = async (): Promise<void> => {
        if (maintenanceRunning || stopping) return;
        maintenanceRunning = true;
        try {
          await messageProcessor.drainPending();
          await storage!.conversations.deleteExpired();
          await purgeStalePending();
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          console.error(`Falló el mantenimiento periódico: ${detail}`);
          emit({ type: 'error', error: error instanceof Error ? error : new Error(detail) });
        } finally {
          maintenanceRunning = false;
        }
      };

      traceStartup('start:whatsapp-start-before');
      await whatsapp.start(
        (message) => messageProcessor.accept(message),
        async () => {
          await messageProcessor.recover();
          await storage!.conversations.deleteExpired();
          await purgeStalePending();
          emit({ type: 'ready' });
        },
      );
      traceStartup('start:whatsapp-start-returned');

      maintenanceTimer = setInterval(() => {
        void runMaintenance();
      }, maintenanceIntervalMs);
      maintenanceTimer.unref?.();

      started = true;
      emit({ type: 'started' });
    } catch (error) {
      try {
        await whatsapp?.close();
      } catch {
        // ignore secondary close errors during startup failure
      } finally {
        try {
          await processor?.waitForCurrentWork();
        } finally {
          storage?.close();
        }
      }
      storage = undefined;
      whatsapp = undefined;
      processor = undefined;
      throw error;
    }
  };

  return {
    start,
    stop,
    getPaths: () => paths,
  };
}
