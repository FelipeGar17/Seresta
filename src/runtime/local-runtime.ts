import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadBusinessConfig } from '../config/load-config.js';
import {
  CalendarAccessError,
  GoogleCalendarConnector,
  getGoogleCalendarWebUrl,
} from '../connectors/google-calendar/google-calendar-connector.js';
import { resolveGoogleCalendarAuthPaths } from '../connectors/google-calendar/google-calendar-auth.js';
import type { WhatsAppConnector } from '../connectors/whatsapp/whatsapp-connector.js';
import { WhatsAppWebConnector } from '../connectors/whatsapp/whatsapp-web-connector.js';
import { ConversationCoordinator } from '../core/conversation/coordinator.js';
import { IncomingMessageProcessor } from '../core/messaging/incoming-message-processor.js';
import {
  purgeCancelledReservations,
  purgeStalePendingReservations,
} from '../core/reservations/reservation-retention.js';
import { openSqliteStorage, type SqliteStorage } from '../core/storage/sqlite-storage.js';
import type { ConfiguracionNegocio } from '../core/types.js';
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

function persistBusinessConfig(configPath: string, business: ConfiguracionNegocio): void {
  try {
    // Persistir representación externa compatible (camelCase/estructura original esperada por load).
    const external: any = {
      businessId: business.businessId,
      nombre: business.name,
      zonaHoraria: business.timezone,
      whatsappNumero: business.whatsappNumber,
      calendarId: business.googleCalendarId,
      servicios: business.services.map((s) => ({
        id: s.id,
        nombre: s.name,
        ...(s.description ? { descripcion: s.description } : {}),
        ...(s.aliases ? { aliases: s.aliases } : {}),
        precio: s.price,
        duracionMinutos: s.durationMinutes,
        activo: s.active,
        businessId: s.businessId,
      })),
      ...(business.paymentMethods ? { metodosPago: business.paymentMethods } : {}),
      ...(business.businessHours ? { horariosAtencion: toExternalHours(business.businessHours) } : {}),
      ...(business.closures
        ? { cierres: business.closures.map((c) => ({ fecha: c.date, ...(c.reason ? { motivo: c.reason } : {}) })) }
        : {}),
      ...(business.bookingPolicy
        ? {
            politicaReservas: {
              ...(business.bookingPolicy.minimumNoticeMinutes !== undefined
                ? { anticipacionMinimaMinutos: business.bookingPolicy.minimumNoticeMinutes }
                : {}),
              ...(business.bookingPolicy.maxDaysAhead !== undefined
                ? { maximoDiasAnticipacion: business.bookingPolicy.maxDaysAhead }
                : {}),
              ...(business.bookingPolicy.appointmentIntervalMinutes !== undefined
                ? { intervaloAgendaMinutos: business.bookingPolicy.appointmentIntervalMinutes }
                : {}),
            },
          }
        : {}),
      ...(business.barbers
        ? {
            barberos: business.barbers.map((b) => ({
              id: b.id,
              nombre: b.name,
              activo: b.active,
              ...((b as any).googleCalendarId ? { calendarId: (b as any).googleCalendarId } : {}),
              ...((b as any).calendarUrl ? { calendarUrl: (b as any).calendarUrl } : {}),
              ...((b as any).shareEmail ? { email: (b as any).shareEmail } : {}),
              ...((b as any).serviceIds ? { serviceIds: (b as any).serviceIds } : {}),
              ...((b as any).businessHours ? { horariosAtencion: toExternalHours((b as any).businessHours) } : {}),
              ...((b as any).closures && (b as any).closures.length > 0
                ? { cierres: (b as any).closures.map((c: any) => ({ fecha: c.date, ...(c.reason ? { motivo: c.reason } : {}) })) }
                : {}),
            })),
          }
        : {}),
    };
    writeFileSync(configPath, `${JSON.stringify(external, null, 2)}\n`, 'utf8');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`No se pudo persistir la configuración actualizada (${configPath}): ${detail}`);
  }
}

function toExternalHours(hours: any): any {
  const out: any = {};
  for (const [day, intervals] of Object.entries(hours ?? {})) {
    if (!Array.isArray(intervals)) continue;
    out[day] = intervals.map((i: any) => ({ abreA: i.opensAt, cierraA: i.closesAt }));
  }
  return out;
}

function wrapCalendarWithRecovery(
  calendar: CalendarLike,
  business: ConfiguracionNegocio,
  configPath: string,
): CalendarLike {
  const heal = async (failedCalendarId: string): Promise<string | null> => {
    const barber = (business.barbers ?? []).find((b) => b.googleCalendarId === failedCalendarId);
    if (!barber) return null;
    const creator = (calendar as any).createSecondaryCalendar as
      | ((summary: string, timeZone: string) => Promise<{ id: string }>)
      | undefined;
    if (!creator) return null;
    try {
      const created = await creator.call(calendar, `${business.name} - ${barber.name}`, business.timezone);
      (barber as any).googleCalendarId = created.id;
      (barber as any).calendarUrl = getGoogleCalendarWebUrl(created.id);
      const activeBarbers = (business.barbers ?? []).filter((b) => b.active && (b as any).googleCalendarId);
      if (!business.googleCalendarId || business.googleCalendarId === failedCalendarId) {
        (business as any).googleCalendarId = activeBarbers[0]?.googleCalendarId ?? created.id;
      }
      persistBusinessConfig(configPath, business);
      console.info(`Calendario recreado para barbero "${barber.name}" (${barber.id}): ${created.id}`);
      return created.id;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error(`No se pudo recrear el calendario del barbero "${barber.name}": ${detail}`);
      return null;
    }
  };

  const withRetry = async <T>(biz: ConfiguracionNegocio, op: () => Promise<T>): Promise<T> => {
    const failedCalendarId = biz.googleCalendarId;
    try {
      return await op();
    } catch (error) {
      if (error instanceof CalendarAccessError && error.status === 404) {
        const newId = await heal(failedCalendarId);
        if (newId) {
          (biz as any).googleCalendarId = newId;
          return await op();
        }
      }
      throw error;
    }
  };

  return {
    listBusyAppointments: (biz, from, to, excludeReservationId) =>
      withRetry(biz, () => calendar.listBusyAppointments(biz, from, to, excludeReservationId)),
    createReservationEvent: (biz, reservation) =>
      withRetry(biz, () => calendar.createReservationEvent(biz, reservation)),
    deleteReservationEvent: (biz, reservation) =>
      withRetry(biz, () => calendar.deleteReservationEvent(biz, reservation)),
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
    const calendar = wrapCalendarWithRecovery(rawCalendar, business, paths.businessConfigPath);
    traceStartup('start:calendar-created');
    const calendarCheckFrom = new Date();
    const calendarCheckTo = new Date(calendarCheckFrom.getTime() + 60_000);
    const barbersToCheck = (business.barbers ?? []).filter(
      (b) => b.active && b.googleCalendarId?.trim(),
    );
    if (barbersToCheck.length > 0) {
      for (const barber of barbersToCheck) {
        await calendar.listBusyAppointments(
          { ...business, googleCalendarId: barber.googleCalendarId! },
          calendarCheckFrom,
          calendarCheckTo,
        );
      }
    } else if (business.googleCalendarId && business.googleCalendarId !== 'pending-calendar') {
      await calendar.listBusyAppointments(
        business,
        calendarCheckFrom,
        calendarCheckTo,
      );
    } else {
      console.warn(
        'No hay calendarios configurados para verificar; crea/asigna calendarios (p.ej. "Crear calendarios faltantes") antes de operar.',
      );
    }
    traceStartup('start:calendar-check-ok');
    emit({ type: 'calendar-ok', calendarId: business.googleCalendarId });

    traceStartup('start:storage-open-before');
    storage = createStorage(paths.sqliteDatabasePath);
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
