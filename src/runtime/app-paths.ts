export interface AppPaths {
  businessConfigPath: string;
  sqliteDatabasePath: string;
  whatsappAuthDataPath: string;
  googleAuthDir: string;
  logsDir: string;
}

export const DEFAULT_APP_PATHS: AppPaths = {
  businessConfigPath: 'negocio.json',
  sqliteDatabasePath: 'data/appointments.sqlite',
  whatsappAuthDataPath: '.wwebjs_auth',
  googleAuthDir: '.google_auth',
  logsDir: 'logs',
};

export function resolveAppPaths(
  overrides: Partial<AppPaths> = {},
): AppPaths {
  return {
    ...DEFAULT_APP_PATHS,
    ...overrides,
  };
}
