import { describe, expect, it } from 'vitest';
import {
  BUSINESS_PROFILES,
  BUSINESS_TYPES,
  capitalizeStaffLabel,
  getBusinessProfile,
  getStaffChangeTerms,
  getStaffLabel,
  isBusinessType,
  normalizeBusinessType,
} from '../../../packages/core/src/config/business-profiles.js';

describe('business-profiles', () => {
  it('define perfiles completos y plantillas de servicios para los 7 rubros', () => {
    expect(BUSINESS_TYPES).toEqual([
      'barberia',
      'peluqueria',
      'unas',
      'estetica',
      'odontologia',
      'consultorio',
      'otro',
    ]);

    for (const type of BUSINESS_TYPES) {
      const profile = BUSINESS_PROFILES[type];
      expect(isBusinessType(type)).toBe(true);
      expect(profile.type).toBe(type);
      expect(profile.staffLabel.singular.length).toBeGreaterThan(0);
      expect(profile.staffLabel.plural.length).toBeGreaterThan(0);
      expect(profile.suggestedServices.length).toBeGreaterThan(0);
    }
  });

  it('normaliza nombres de rubro con tildes o ñ y rechaza desconocidos', () => {
    expect(normalizeBusinessType('Barbería')).toBe('barberia');
    expect(normalizeBusinessType('Peluquería')).toBe('peluqueria');
    expect(normalizeBusinessType('Uñas')).toBe('unas');
    expect(normalizeBusinessType('Estética')).toBe('estetica');
    expect(normalizeBusinessType('Odontología')).toBe('odontologia');
    expect(normalizeBusinessType('consultorio')).toBe('consultorio');
    expect(normalizeBusinessType('otro')).toBe('otro');
    expect(normalizeBusinessType('restaurante')).toBeUndefined();
  });

  it('usa barbería por defecto y respeta etiqueta personalizada', () => {
    expect(getBusinessProfile().type).toBe('barberia');
    expect(getStaffLabel()).toEqual({
      singular: 'barbero',
      plural: 'barberos',
    });
    expect(getStaffLabel({ businessType: 'odontologia' })).toEqual({
      singular: 'odontólogo',
      plural: 'odontólogos',
    });
    expect(
      getStaffLabel({
        businessType: 'otro',
        staffLabel: { singular: 'fisioterapeuta', plural: 'fisioterapeutas' },
      }),
    ).toEqual({
      singular: 'fisioterapeuta',
      plural: 'fisioterapeutas',
    });
    expect(capitalizeStaffLabel('odontólogo')).toBe('Odontólogo');
  });

  it('incluye sinónimos estándar y etiquetas personalizadas para cambio de profesional', () => {
    const terms = getStaffChangeTerms({
      businessType: 'otro',
      staffLabel: { singular: 'Fisioterapeuta', plural: 'Fisioterapeutas' },
    });

    expect(terms).toEqual(
      expect.arrayContaining([
        'barbero',
        'estilista',
        'manicurista',
        'odontologo',
        'doctor',
        'especialista',
        'profesional',
        'fisioterapeuta',
        'fisioterapeutas',
      ]),
    );
  });
});
