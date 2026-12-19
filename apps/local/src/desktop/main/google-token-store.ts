import { safeStorage } from 'electron';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Auth } from 'googleapis';
import {
  createFileGoogleCalendarTokenStore,
  loadGoogleCalendarTokens,
  resolveGoogleCalendarAuthPaths,
  type GoogleCalendarAuthPaths,
  type GoogleCalendarTokenStore,
} from '../../connectors/google-calendar/google-calendar-auth.js';

const ENCRYPTED_TOKENS_FILE = 'tokens.enc';

function isMissingFile(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

export interface DesktopTokenStoreOptions {
  /**
   * Fase de transición (pre-publicación): conservar tokens.json plano para
   * permitir pruebas por CLI (`npm start` / `npm run calendar:auth`) y por
   * Electron. Antes de la primera versión pública, activar eliminación del
   * plano (SERESTA_DELETE_PLAIN_TOKENS=1) o cambiar el default.
   */
  deletePlainTokens?: boolean;
}

export function createDesktopGoogleCalendarTokenStore(
  paths: GoogleCalendarAuthPaths = resolveGoogleCalendarAuthPaths(),
  options: DesktopTokenStoreOptions = {},
): GoogleCalendarTokenStore {
  const encryptedPath = join(paths.authDir, ENCRYPTED_TOKENS_FILE);
  const fileStore = createFileGoogleCalendarTokenStore(paths);
  const deletePlainTokens =
    options.deletePlainTokens ?? process.env.SERESTA_DELETE_PLAIN_TOKENS === '1';

  const canUseSafeStorage = (): boolean => {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  };

  const removePlainTokens = async (): Promise<void> => {
    if (!deletePlainTokens) return;
    try {
      await unlink(paths.tokenPath);
    } catch (error) {
      if (!isMissingFile(error)) throw error;
    }
  };

  return {
    async load() {
      if (canUseSafeStorage()) {
        try {
          const encrypted = await readFile(encryptedPath);
          const decrypted = safeStorage.decryptString(encrypted);
          return JSON.parse(decrypted) as Auth.Credentials;
        } catch (error) {
          if (!isMissingFile(error)) throw error;
        }

        // Migración: tokens planos existentes -> cifrados.
        const plain = await loadGoogleCalendarTokens(paths);
        if (plain) {
          await this.save(plain);
          await removePlainTokens();
          return plain;
        }
        return null;
      }

      return fileStore.load();
    },

    async save(tokens) {
      if (canUseSafeStorage()) {
        await mkdir(paths.authDir, { recursive: true });
        const encrypted = safeStorage.encryptString(JSON.stringify(tokens));
        await writeFile(encryptedPath, encrypted);
        if (deletePlainTokens) {
          await removePlainTokens();
        } else {
          // Transición: mantener tokens.json para pruebas por CLI.
          await fileStore.save(tokens);
        }
        return;
      }

      await fileStore.save(tokens);
    },

    async delete() {
      try {
        await unlink(encryptedPath);
      } catch (error) {
        if (!isMissingFile(error)) throw error;
      }
      await fileStore.delete();
    },
  };
}
