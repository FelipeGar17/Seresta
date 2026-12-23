import { describe, expect, it } from 'vitest';
import {
  calendarLink,
  configToFormDraft,
  createEmptyBarberDraft,
  createEmptyServiceDraft,
  formatCalendarDate,
  formDraftToConfig,
  isBusinessClosedOn,
  readBarbers,
  withBarberActive,
  withBarberCalendarUnlinked,
  withBarberClosure,
  withBusinessClosure,
} from '../../../apps/local/src/desktop/renderer/config-model.js';
import type { JsonObject } from '../../../apps/local/src/desktop/renderer/config-model.js';
import {
  bannerFor,
  mascotAssetPath,
  needsCalendarReauth,
  transitionToast,
} from '../../../apps/local/src/desktop/renderer/status-copy.js';
import type { DesktopStatusSnapshot } from '../../../apps/local/src/desktop/shared/ipc.js';

function sampleRawConfig(): JsonObject {
  return {
    businessId: 'barberia-el-corte',
    nombre: 'Barbería El Corte',
    zonaHoraria: 'America/Bogota',
    whatsappNumero: '573001112233',
    calendarId: 'principal@group.calendar.google.com',
    metodosPago: ['Efectivo', 'Nequi'],
    politicaReservas: {
      anticipacionMinimaMinutos: 30,
      intervaloAgendaMinutos: 30,
    },
    cierres: [{ fecha: '2026-12-25', motivo: 'Navidad' }],
    servicios: [
      {
        id: 'corte',
        nombre: 'Corte clásico',
        descripcion: 'Corte con tijera y máquina',
        aliases: ['corte cabello'],
        precio: 25000,
        duracionMinutos: 30,
        activo: true,
        businessId: 'barberia-el-corte',
      },
      {
        id: 'barba',
        nombre: 'Arreglo de barba',
        descripcion: 'Perfilado con toalla caliente',
        aliases: ['perfilado'],
        precio: 18000,
        duracionMinutos: 20,
        activo: true,
        businessId: 'barberia-el-corte',
      },
    ],
    horariosAtencion: {
      monday: [
        { abreA: '09:00', cierraA: '12:30' },
        { abreA: '14:00', cierraA: '19:00' },
      ],
    },
    barberos: [
      {
        id: 'carlos',
        nombre: 'Carlos',
        activo: true,
        calendarId: 'cal-carlos@group.calendar.google.com',
        calendarUrl: 'https://calendar.google.com/calendar/embed?src=cal-carlos',
        cierres: [{ fecha: '2026-12-08', motivo: 'Cita médica' }],
      },
      {
        id: 'mateo',
        nombre: 'Mateo',
        activo: true,
        calendarId: 'cal-mateo@group.calendar.google.com',
        calendarUrl: 'https://calendar.google.com/calendar/embed?src=cal-mateo',
        email: 'mateo@gmail.com',
        serviceIds: ['barba'],
        cierres: [{ fecha: '2026-12-07', motivo: 'Hoy no trabaja' }],
      },
    ],
  };
}

describe('desktop renderer config-model', () => {
  it('preserva id y metadatos por originalId (y NO por índice) al eliminar el primer servicio o barbero', () => {
    const raw = sampleRawConfig();
    const draft = configToFormDraft(raw);

    // Eliminamos el primer servicio ("corte") y el primer barbero ("carlos").
    draft.services = draft.services.slice(1);
    draft.barbers = draft.barbers.slice(1);

    const saved = formDraftToConfig(draft, raw);
    const servicios = saved.servicios as JsonObject[];
    const barberos = saved.barberos as JsonObject[];

    expect(servicios).toHaveLength(1);
    expect(servicios[0]?.id).toBe('barba');
    expect(servicios[0]?.nombre).toBe('Arreglo de barba');
    expect(servicios[0]?.descripcion).toBe('Perfilado con toalla caliente');
    expect(servicios[0]?.aliases).toEqual(['perfilado']);

    expect(barberos).toHaveLength(1);
    expect(barberos[0]?.id).toBe('mateo');
    expect(barberos[0]?.nombre).toBe('Mateo');
    expect(barberos[0]?.calendarId).toBe('cal-mateo@group.calendar.google.com');
    expect(barberos[0]?.calendarUrl).toBe('https://calendar.google.com/calendar/embed?src=cal-mateo');
    expect(barberos[0]?.cierres).toEqual([{ fecha: '2026-12-07', motivo: 'Hoy no trabaja' }]);
  });

  it('preserva campos globales no expuestos en la UI y múltiples tramos horarios por día', () => {
    const raw = sampleRawConfig();
    const draft = configToFormDraft(raw);
    draft.name = 'Barbería El Corte Norte';

    const saved = formDraftToConfig(draft, raw);
    expect(saved.nombre).toBe('Barbería El Corte Norte');
    expect(saved.metodosPago).toEqual(['Efectivo', 'Nequi']);
    expect(saved.politicaReservas).toEqual({
      anticipacionMinimaMinutos: 30,
      intervaloAgendaMinutos: 30,
    });
    expect(saved.cierres).toEqual([{ fecha: '2026-12-25', motivo: 'Navidad' }]);
    expect(saved.horariosAtencion).toEqual({
      monday: [
        { abreA: '09:00', cierraA: '12:30' },
        { abreA: '14:00', cierraA: '19:00' },
      ],
    });
  });

  it('preserva tipo de negocio y etiqueta profesional, con compatibilidad de alias', () => {
    const raw: JsonObject = {
      ...sampleRawConfig(),
      tipoNegocio: 'odontologia',
      etiquetaProfesional: { singular: 'doctora', plural: 'doctoras' },
    };
    const draft = configToFormDraft(raw);
    expect(draft.businessType).toBe('odontologia');
    expect(draft.staffLabelSingular).toBe('doctora');
    expect(draft.staffLabelPlural).toBe('doctoras');

    const saved = formDraftToConfig(draft, raw);
    expect(saved.tipoNegocio).toBe('odontologia');
    expect(saved.etiquetaProfesional).toEqual({ singular: 'doctora', plural: 'doctoras' });
    expect(saved.businessType).toBeUndefined();
    expect(saved.staffLabel).toBeUndefined();

    // Quitar la etiqueta personalizada vuelve a usar la del perfil del rubro.
    draft.staffLabelSingular = '  ';
    draft.staffLabelPlural = '  ';
    const cleared = formDraftToConfig(draft, raw);
    expect(cleared.etiquetaProfesional).toBeUndefined();
  });

  it('normaliza a barbería un tipo de negocio desconocido proveniente de datos previos', () => {
    const raw = { ...sampleRawConfig(), tipoNegocio: 'ferreteria' };
    const draft = configToFormDraft(raw);
    expect(draft.businessType).toBe('barberia');
    const saved = formDraftToConfig(draft, raw);
    expect(saved.tipoNegocio).toBe('barberia');
  });

  it('genera IDs únicos si se agregan elementos nuevos con el mismo nombre', () => {
    const draft = configToFormDraft(undefined);
    const s1 = { ...createEmptyServiceDraft(), name: 'Corte' };
    const s2 = { ...createEmptyServiceDraft(), name: 'Corte' };
    const b1 = { ...createEmptyBarberDraft(), name: 'Andrés' };
    const b2 = { ...createEmptyBarberDraft(), name: 'Andrés' };

    const saved = formDraftToConfig(
      { ...draft, name: 'Mi Barbería', services: [s1, s2], barbers: [b1, b2] },
      undefined,
    );
    const serviceIds = (saved.servicios as JsonObject[]).map((s) => s.id);
    const barberIds = (saved.barberos as JsonObject[]).map((b) => b.id);

    expect(serviceIds).toEqual(['corte', 'corte-2']);
    expect(barberIds).toEqual(['andres', 'andres-2']);
  });

  it('gestiona cierres de hoy y baja segura de barberos sin mutar ni perder calendarios', () => {
    const raw = sampleRawConfig();
    expect(isBusinessClosedOn(raw, '2026-12-07')).toBe(false);

    const closedBiz = withBusinessClosure(raw, '2026-12-07', true);
    expect(isBusinessClosedOn(closedBiz, '2026-12-07')).toBe(true);
    expect(isBusinessClosedOn(raw, '2026-12-07')).toBe(false);

    const reopenedMateo = withBarberClosure(raw, 'mateo', '2026-12-07', false);
    const barbersAfterReopen = readBarbers(reopenedMateo, '2026-12-07');
    expect(barbersAfterReopen.find((b) => b.id === 'mateo')?.closedToday).toBe(false);

    const deactivatedCarlos = withBarberActive(raw, 'carlos', false);
    const carlos = readBarbers(deactivatedCarlos, '2026-12-07').find((b) => b.id === 'carlos');
    expect(carlos?.active).toBe(false);
    expect(carlos?.calendarId).toBe('cal-carlos@group.calendar.google.com');
    expect(calendarLink(carlos ?? {})).toBe('https://calendar.google.com/calendar/embed?src=cal-carlos');
  });

  it('formatea fechas calendario sin desplazar el día en zonas UTC-5', () => {
    const formatted = formatCalendarDate('2026-12-07');
    expect(formatted.toLowerCase()).toContain('lunes');
    expect(formatted).toContain('7');
  });

  it('desvincula el calendario de un barbero y reasigna el calendarId raíz si apuntaba al eliminado', () => {
    const raw: JsonObject = {
      ...sampleRawConfig(),
      calendarId: 'cal-carlos@group.calendar.google.com',
    };

    const afterCarlosUnlinked = withBarberCalendarUnlinked(raw, 'carlos');
    const barbers1 = readBarbers(afterCarlosUnlinked, '2026-12-07');
    expect(barbers1.find((b) => b.id === 'carlos')?.calendarId).toBeUndefined();
    expect(barbers1.find((b) => b.id === 'carlos')?.calendarUrl).toBeUndefined();
    // El calendarId raíz pasa a Mateo (siguiente barbero activo con calendario).
    expect(afterCarlosUnlinked.calendarId).toBe('cal-mateo@group.calendar.google.com');

    const afterMateoUnlinked = withBarberCalendarUnlinked(afterCarlosUnlinked, 'mateo');
    expect(afterMateoUnlinked.calendarId).toBe('');
  });
});

describe('desktop renderer status-copy', () => {
  function baseSnapshot(state: DesktopStatusSnapshot['state']): DesktopStatusSnapshot {
    return {
      state,
      detail: 'Detalle técnico',
      components: {
        whatsapp: { state: 'idle', label: 'En espera', detail: '' },
        calendar: { state: 'idle', label: 'En espera', detail: '' },
        inbox: { state: 'idle', label: 'En espera', detail: '' },
      },
    };
  }

  it('afirma o niega con claridad el estado de Seresta y sus transiciones', () => {
    expect(bannerFor(baseSnapshot('ready')).title).toContain('Seresta está atendiendo');
    expect(bannerFor(baseSnapshot('ready')).mascot).toBe('feliz');
    expect(mascotAssetPath(bannerFor(baseSnapshot('ready')).mascot)).toBe('./assets/seresta-feliz.webp');

    expect(bannerFor(baseSnapshot('stopped')).title).toContain('Seresta está apagada');
    expect(bannerFor(baseSnapshot('stopped')).mascot).toBe('saludo');

    expect(bannerFor(baseSnapshot('starting')).mascot).toBe('trabajando');
    expect(bannerFor(baseSnapshot('awaiting-whatsapp-link')).mascot).toBe('pensando');
    expect(bannerFor(baseSnapshot('error')).mascot).toBe('error');

    const calAuthSnap = baseSnapshot('error');
    calAuthSnap.components.calendar = {
      state: 'action-required',
      label: 'Reconectar',
      detail: 'Falta permiso',
      action: 'reauthorize-calendar',
    };
    expect(bannerFor(calAuthSnap).title).toContain('reconecta Google Calendar');

    const toastReady = transitionToast('starting', baseSnapshot('ready'));
    expect(toastReady?.type).toBe('success');
    expect(toastReady?.title).toContain('atendiendo');
  });

  it('guía a revisar calendarios sin confundirlo con reautorizar Google', () => {
    const snap = baseSnapshot('error');
    snap.components.calendar = {
      state: 'action-required',
      label: 'Calendario no encontrado',
      detail: 'El calendario de «Ana» ya no existe.',
      action: 'open-barbers',
      actionLabel: 'Revisar calendarios',
    };
    snap.missingCalendars = [{ calendarId: 'cal-ana', barberId: 'ana', barberName: 'Ana' }];

    expect(bannerFor(snap).title).toContain('revisa tus calendarios');
    expect(bannerFor(snap).tone).toBe('warning');
    expect(needsCalendarReauth(snap)).toBe(false);

    const toast = transitionToast('starting', snap);
    expect(toast?.type).toBe('warning');
    expect(toast?.title).toContain('calendarios');

    // Aunque el runtime siga «listo», un calendario desaparecido pide atención.
    const readyStale = baseSnapshot('ready');
    readyStale.missingCalendars = snap.missingCalendars;
    expect(bannerFor(readyStale).tone).toBe('warning');
  });
});
