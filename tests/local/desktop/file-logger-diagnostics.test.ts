import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  RotatingFileLogger,
  redactSensitiveText,
} from '../../../apps/local/src/desktop/main/file-logger.js';
import { DiagnosticsStore } from '../../../apps/local/src/desktop/main/diagnostics.js';
import type { DesktopStatusSnapshot } from '../../../apps/local/src/desktop/shared/ipc.js';

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const makeTempDir = (): string => {
  const directory = mkdtempSync(join(tmpdir(), 'seresta-logs-'));
  temporaryDirectories.push(directory);
  return directory;
};

describe('redactSensitiveText y RotatingFileLogger', () => {
  it('oculta correos, teléfonos, secretos y rutas de usuario', () => {
    const redacted = redactSensitiveText(
      'contacto ana@example.com +57 300 111 2233 access_token=abc123 Bearer xyz.abc C:\\Users\\Felipe\\seresta',
    );
    expect(redacted).not.toContain('ana@example.com');
    expect(redacted).not.toContain('300');
    expect(redacted).not.toContain('abc123');
    expect(redacted).not.toContain('xyz.abc');
    expect(redacted).not.toContain('Felipe');
    expect(redacted).toContain('[correo]');
    expect(redacted).toContain('[número]');
    expect(redacted).toContain('[secreto]');
    expect(redacted).toContain('[ruta-usuario]');
  });

  it('rota archivos al superar el tamaño y conserva solo los históricos configurados', () => {
    const directory = makeTempDir();
    const logger = new RotatingFileLogger({
      logsDir: directory,
      fileName: 'prueba.log',
      maxBytes: 300,
      maxFiles: 2,
    });

    for (let index = 0; index < 8; index += 1) {
      logger.log('info', `evento-${index} ${'x'.repeat(120)}`);
    }

    const files = readdirSync(directory).sort();
    expect(files).toEqual(['prueba.log', 'prueba.log.1', 'prueba.log.2']);
    for (const file of files) {
      expect(statSync(join(directory, file)).size).toBeLessThanOrEqual(300);
    }
    const current = readFileSync(join(directory, 'prueba.log'), 'utf8');
    expect(current).toContain('evento-7');
    const archive = readFileSync(join(directory, 'prueba.log.1'), 'utf8');
    expect(archive.trim().length).toBeGreaterThan(0);
  });

  it('no falla si el directorio de logs no se puede resolver', () => {
    const logger = new RotatingFileLogger({
      logsDir: () => {
        throw new Error('sin ruta');
      },
    });
    expect(() => logger.log('error', 'fallo simulado')).not.toThrow();
  });
});

describe('DiagnosticsStore', () => {
  const status: DesktopStatusSnapshot = {
    state: 'starting',
    detail: 'Iniciando sesión de ana@example.com',
    whatsappQrDataUrl: 'data:image/png;base64,AAAA',
    calendarId: 'calendario@group.calendar.google.com',
    components: {
      whatsapp: {
        state: 'ok',
        label: 'WhatsApp',
        detail: 'Número +57 300 111 2233 conectado',
      },
      calendar: {
        state: 'ok',
        label: 'Google Calendar',
        detail: 'Calendario calendario@group.calendar.google.com revisado',
      },
      inbox: { state: 'ok', label: 'Bandeja', detail: 'Sin pendientes' },
    },
  };

  it('redacta eventos, reenvía el log sanitizado y omite el QR y calendarId del snapshot', () => {
    const written: Array<{ level: string; message: string }> = [];
    const store = new DiagnosticsStore((level, message) => {
      written.push({ level, message });
    });

    store.add('warning', 'Error con token=secreto123 en C:\\Users\\Ana\\app');

    expect(written).toHaveLength(1);
    expect(written[0]?.level).toBe('warning');
    expect(written[0]?.message).not.toContain('secreto123');
    expect(written[0]?.message).not.toContain('Ana');

    const snapshot = store.snapshot(status);
    expect('whatsappQrDataUrl' in snapshot.status).toBe(false);
    expect('calendarId' in snapshot.status).toBe(false);
    expect(snapshot.status.detail).not.toContain('ana@example.com');
    expect(snapshot.status.components.whatsapp.detail).not.toContain('300');
    expect(snapshot.status.components.calendar.detail).not.toContain('calendario@');
    expect(snapshot.events).toHaveLength(1);
    expect(snapshot.events[0]?.message).not.toContain('secreto123');
  });

  it('mantiene como máximo 200 eventos en memoria', () => {
    const store = new DiagnosticsStore();
    for (let index = 0; index < 205; index += 1) {
      store.add('info', `evento-${index}`);
    }
    const events = store.list();
    expect(events).toHaveLength(200);
    expect(events[0]?.message).toBe('evento-204');
  });
});
