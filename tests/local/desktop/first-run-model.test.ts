import { describe, expect, it } from 'vitest';
import { parseBusinessConfig } from '../../../packages/core/src/config/load-config.js';
import { getStaffLabel } from '../../../packages/core/src/config/business-profiles.js';
import {
  getUiBusinessProfile,
  UI_BUSINESS_PROFILES,
} from '../../../apps/local/src/desktop/renderer/business-profile-ui.js';
import {
  createEmptyBarberDraft,
  createEmptyServiceDraft,
  createEmptyWeeklyHours,
} from '../../../apps/local/src/desktop/renderer/config-model.js';
import type { BusinessFormDraft } from '../../../apps/local/src/desktop/renderer/config-model.js';
import {
  FIRST_RUN_STEPS,
  createFirstRunDraft,
  firstFailingStep,
  firstRunStepChecks,
  firstRunToConfig,
  isTimeZoneValid,
  normalizeWhatsappDigits,
  summarizeWeeklyHours,
  validateBusinessStep,
  validateCalendarStep,
  validateFirstRunDraft,
  validateHoursStep,
  validateServicesStep,
  validateTeamStep,
} from '../../../apps/local/src/desktop/renderer/first-run.js';

function validDraft(): BusinessFormDraft {
  const draft = createFirstRunDraft();
  draft.name = 'Barbería El Corte';
  draft.whatsappNumber = '573001112233';
  draft.timeZone = 'America/Bogota';
  draft.services = [
    {
      ...createEmptyServiceDraft(),
      name: 'Corte clásico',
      durationMinutes: 30,
      price: 25000,
    },
  ];
  draft.calendarId = 'principal@group.calendar.google.com';
  return draft;
}

describe('asistente de primera ejecución · pasos', () => {
  it('define el orden de pasos sin duplicados y con un resumen final', () => {
    const ids = FIRST_RUN_STEPS.map((step) => step.id);
    expect(ids).toEqual(['business', 'services', 'hours', 'team', 'calendar', 'review']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(FIRST_RUN_STEPS.at(-1)?.id).toBe('review');
    for (const step of FIRST_RUN_STEPS) {
      expect(step.mascot).toBeTruthy();
      expect(step.serestaTipTitle.length).toBeGreaterThan(3);
      expect(step.serestaTip.length).toBeGreaterThan(10);
    }
    expect(getUiBusinessProfile('barberia').suggestedServices.length).toBeGreaterThanOrEqual(3);
  });

  it('valida nombre, WhatsApp con código de país y zona horaria', () => {
    const draft = validDraft();
    expect(validateBusinessStep(draft).ok).toBe(true);

    expect(validateBusinessStep({ ...draft, name: '   ' }).issues[0]?.message).toContain('nombre');
    expect(validateBusinessStep({ ...draft, whatsappNumber: '12345' }).issues[0]?.message).toContain(
      'código de país',
    );
    expect(
      validateBusinessStep({ ...draft, whatsappNumber: '+57 (300) 111-2233' }).ok,
    ).toBe(true);
    expect(validateBusinessStep({ ...draft, timeZone: 'Marte/Olympus' }).ok).toBe(false);
    expect(isTimeZoneValid('America/Bogota')).toBe(true);
    expect(normalizeWhatsappDigits('+57 (300) 111-2233')).toBe('573001112233');
  });

  it('exige servicios con nombre, duración positiva y sin nombres repetidos', () => {
    const draft = validDraft();
    expect(validateServicesStep(draft).ok).toBe(true);

    // Una fila totalmente vacía se descarta al guardar: no bloquea el paso.
    expect(
      validateServicesStep({ ...draft, services: [{ ...createEmptyServiceDraft() }] }).ok,
    ).toBe(false);

    const duplicated = {
      ...draft,
      services: [
        { ...createEmptyServiceDraft(), name: 'Corte', durationMinutes: 30 },
        { ...createEmptyServiceDraft(), name: 'corte', durationMinutes: 20 },
      ],
    };
    expect(validateServicesStep(duplicated).issues.some((i) => i.message.includes('mismo nombre'))).toBe(
      true,
    );

    const invalid = {
      ...draft,
      services: [{ ...createEmptyServiceDraft(), name: 'Corte', durationMinutes: 0, price: -1 }],
    };
    const messages = validateServicesStep(invalid).issues.map((i) => i.message).join(' ');
    expect(messages).toContain('duración');
    expect(messages).toContain('precio');
  });

  it('valida tramos horarios: al menos un día, apertura anterior al cierre y sin solapes', () => {
    const draft = validDraft();
    expect(validateHoursStep(draft).ok).toBe(true);
    expect(summarizeWeeklyHours(draft)).toContain('Lun');
    expect(summarizeWeeklyHours(draft)).toContain('09:00');

    const closed = {
      ...draft,
      businessHours: createEmptyWeeklyHours(false),
    };
    expect(validateHoursStep(closed).issues[0]?.message).toContain('al menos un día');

    const badRange = {
      ...draft,
      businessHours: {
        ...draft.businessHours,
        monday: [{ uid: 'x', opensAt: '19:00', closesAt: '09:00' }],
      },
    };
    expect(validateHoursStep(badRange).issues[0]?.message).toContain('inválido');

    const overlapping = {
      ...draft,
      businessHours: {
        ...draft.businessHours,
        monday: [
          { uid: 'a', opensAt: '09:00', closesAt: '14:00' },
          { uid: 'b', opensAt: '13:00', closesAt: '18:00' },
        ],
      },
    };
    expect(
      validateHoursStep(overlapping).issues.some((i) => i.message.includes('superponen')),
    ).toBe(true);
  });

  it('valida el equipo opcional: nombres únicos y correo con formato', () => {
    const draft = validDraft();
    expect(validateTeamStep(draft).ok).toBe(true);

    const withBlank = {
      ...draft,
      barbers: [{ ...createEmptyBarberDraft() }],
    };
    expect(validateTeamStep(withBlank).issues[0]?.message).toContain('nombre');

    const team = {
      ...draft,
      barbers: [
        { ...createEmptyBarberDraft(), name: 'Carlos', email: 'carlos@gmail.com' },
        { ...createEmptyBarberDraft(), name: 'carlos' },
      ],
    };
    expect(validateTeamStep(team).issues.some((i) => i.message.includes('repetido'))).toBe(true);

    const badEmail = {
      ...draft,
      barbers: [{ ...createEmptyBarberDraft(), name: 'Mateo', email: 'mateo-correo' }],
    };
    expect(validateTeamStep(badEmail).issues.some((i) => i.message.includes('correo'))).toBe(true);
  });

  it('exige un calendario y agrega los problemas de todos los pasos', () => {
    const draft = validDraft();
    expect(validateCalendarStep(draft).ok).toBe(true);
    expect(validateCalendarStep({ ...draft, calendarId: '  ' }).ok).toBe(false);

    const checks = firstRunStepChecks({ ...draft, name: '', calendarId: '' });
    expect(checks.business.ok).toBe(false);
    expect(checks.calendar.ok).toBe(false);
    expect(checks.review.ok).toBe(false);

    const overall = validateFirstRunDraft({ ...draft, name: '' });
    expect(overall.ok).toBe(false);
    expect(overall.issues.some((entry) => entry.step === 'business')).toBe(true);
    expect(firstFailingStep({ ...draft, name: '' })).toBe('business');
  });
});

describe('asistente de primera ejecución · configuración final', () => {
  it('genera un negocio.json válido para el backend con servicios y horarios', () => {
    const draft = validDraft();
    draft.services.push({ ...createEmptyServiceDraft(), name: 'Barba', durationMinutes: 20 });

    const raw = firstRunToConfig(draft, undefined);
    const parsed = parseBusinessConfig(raw);

    expect(parsed.name).toBe('Barbería El Corte');
    expect(parsed.whatsappNumber).toBe('573001112233');
    expect(parsed.timezone).toBe('America/Bogota');
    expect(parsed.googleCalendarId).toBe('principal@group.calendar.google.com');
    expect(parsed.services.map((service) => service.id)).toEqual(['corte-clasico', 'barba']);
  });

  it('permite crear barberos sin calendario propio y usar el del negocio como respaldo', () => {
    const draft = validDraft();
    draft.barbers = [
      { ...createEmptyBarberDraft(), name: 'Carlos', email: 'carlos@gmail.com' },
      { ...createEmptyBarberDraft(), name: 'Mateo' },
    ];

    const raw = firstRunToConfig(draft, undefined);
    const parsed = parseBusinessConfig(raw);
    const barbers = parsed.barbers ?? [];

    expect(barbers).toHaveLength(2);
    expect(barbers[0]?.name).toBe('Carlos');
    expect(barbers[0]?.googleCalendarId).toBeUndefined();
    expect(parsed.googleCalendarId).toBe('principal@group.calendar.google.com');
  });

  it('respeta el nombre del negocio en el resumen final', () => {
    const draft = validDraft();
    draft.name = 'Studio Nova';
    const raw = firstRunToConfig(draft, undefined);
    expect(raw.businessId).toBe('studio-nova');
    expect(raw.nombre).toBe('Studio Nova');
  });

  it('guarda tipo de negocio y etiqueta personalizada que el Núcleo acepta', () => {
    const draft = validDraft();
    draft.businessType = 'odontologia';
    const dentalRaw = firstRunToConfig(draft, undefined);
    expect(dentalRaw.tipoNegocio).toBe('odontologia');
    expect(dentalRaw.etiquetaProfesional).toBeUndefined();
    const dental = parseBusinessConfig(dentalRaw);
    expect(dental.businessType).toBe('odontologia');
    expect(dental.staffLabel).toBeUndefined();
    expect(getStaffLabel(dental)).toEqual({ singular: 'odontólogo', plural: 'odontólogos' });

    draft.businessType = 'otro';
    draft.staffLabelSingular = 'terapeuta';
    draft.staffLabelPlural = 'terapeutas';
    const customRaw = firstRunToConfig(draft, undefined);
    const custom = parseBusinessConfig(customRaw);
    expect(custom.businessType).toBe('otro');
    expect(custom.staffLabel).toEqual({ singular: 'terapeuta', plural: 'terapeutas' });
  });

  it('usa el perfil del Núcleo para etiquetas y servicios sugeridos', () => {
    expect(UI_BUSINESS_PROFILES.map((profile) => profile.type)).toEqual([
      'barberia',
      'peluqueria',
      'unas',
      'estetica',
      'odontologia',
      'consultorio',
      'otro',
    ]);
    expect(getUiBusinessProfile('unas').displayName).toBe('Estudio de uñas');
    expect(getUiBusinessProfile('unas').suggestedServices[0]?.name).toBe('Manicura tradicional');
    expect(getUiBusinessProfile('tipo-inexistente').type).toBe('barberia');
    expect(getUiBusinessProfile('otro')).toMatchObject({
      staffSingular: 'profesional',
      staffPlural: 'profesionales',
    });
  });
});
