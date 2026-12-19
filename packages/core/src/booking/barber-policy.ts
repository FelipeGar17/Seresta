import type {
  BarberConfig,
  ConfiguracionNegocio,
  Service,
} from '../types.js';

export const getActiveBarbers = (
  business: ConfiguracionNegocio,
): BarberConfig[] => (business.barbers ?? []).filter((barber) => barber.active);

export const getAvailableBarbers = (
  business: ConfiguracionNegocio,
): BarberConfig[] =>
  getActiveBarbers(business).filter(
    (barber) => Boolean(barber.googleCalendarId?.trim()),
  );

export const findBarber = (
  business: ConfiguracionNegocio,
  barberId: string,
): BarberConfig | undefined =>
  business.barbers?.find((barber) => barber.id === barberId);

export const getBarberForBooking = (
  business: ConfiguracionNegocio,
  barberId: string,
): BarberConfig => {
  const barber = findBarber(business, barberId);
  if (!barber || !barber.active) {
    throw new Error(`El barbero "${barberId}" no está activo en el negocio.`);
  }
  if (!barber.googleCalendarId?.trim()) {
    throw new Error(
      `El barbero "${barberId}" no tiene un calendario configurado.`,
    );
  }
  return barber;
};

export const getBarberForExistingReservation = (
  business: ConfiguracionNegocio,
  barberId: string,
): BarberConfig => {
  const barber = findBarber(business, barberId);
  if (!barber) {
    throw new Error(
      `No se encontró el barbero "${barberId}" de la cita en la configuración.`,
    );
  }
  if (!barber.googleCalendarId?.trim()) {
    throw new Error(
      `El calendario del barbero "${barberId}" ya no está configurado.`,
    );
  }
  return barber;
};

export const getBusinessForBarber = (
  business: ConfiguracionNegocio,
  barber: BarberConfig,
): ConfiguracionNegocio => {
  if (!barber.googleCalendarId?.trim()) {
    throw new Error(
      `El barbero "${barber.id}" no tiene un calendario configurado.`,
    );
  }

  const mergedClosures = [
    ...(business.closures ?? []),
    ...(barber.closures ?? []),
  ];

  return {
    ...business,
    googleCalendarId: barber.googleCalendarId,
    businessHours: barber.businessHours ?? business.businessHours,
    ...(mergedClosures.length > 0 ? { closures: mergedClosures } : { closures: business.closures }),
  };
};

export const getServicesForBarber = (
  business: ConfiguracionNegocio,
  barberId: string,
): Service[] => {
  const barber = getBarberForBooking(business, barberId);
  const activeServices = business.services.filter((service) => service.active);
  if (barber.serviceIds === undefined) return activeServices;

  const servicesById = new Map(
    activeServices.map((service) => [service.id, service]),
  );
  const unavailableIds = barber.serviceIds.filter(
    (serviceId) => !servicesById.has(serviceId),
  );
  if (unavailableIds.length > 0) {
    throw new Error(
      `El barbero "${barberId}" tiene servicios inexistentes o inactivos: ${unavailableIds.join(', ')}.`,
    );
  }

  const allowedIds = new Set(barber.serviceIds);
  return activeServices.filter((service) => allowedIds.has(service.id));
};

export const getBusinessWithBarberServices = (
  business: ConfiguracionNegocio,
  barberId: string,
): ConfiguracionNegocio => ({
  ...business,
  services: getServicesForBarber(business, barberId),
});
