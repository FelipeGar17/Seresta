import type { ConfiguracionNegocio } from '../../../src/core/types.js';

export const withDefaultBarber = (
  business: ConfiguracionNegocio,
): ConfiguracionNegocio => {
  business.barbers = [
    {
      id: 'barber-default',
      name: 'Barbero principal',
      active: true,
      googleCalendarId: business.googleCalendarId,
    },
  ];
  return business;
};
