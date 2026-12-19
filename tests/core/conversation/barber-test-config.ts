import type { ConfiguracionNegocio } from '../../../packages/core/src/types.js';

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
