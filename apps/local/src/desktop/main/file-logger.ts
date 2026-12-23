import {
  appendFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { join } from 'node:path';

export type LogLevel = 'info' | 'warning' | 'error';

export interface RotatingFileLoggerOptions {
  /** Carpeta de logs (admite función para resolver `userData/logs` tras `app.whenReady`). */
  logsDir: string | (() => string);
  fileName?: string;
  maxBytes?: number;
  /** Cantidad de archivos históricos conservados además del actual. */
  maxFiles?: number;
}

const DEFAULT_MAX_BYTES = 1_048_576;
const DEFAULT_MAX_FILES = 5;
const MAX_MESSAGE_LENGTH = 1_000;

/**
 * Sanitiza texto antes de escribirlo en disco o mostrarlo en diagnóstico.
 * No registra mensajes de clientes por sí mismo; esta capa evita además que
 * correos, teléfonos, rutas de usuario o secretos técnicos lleguen al log.
 */
export function redactSensitiveText(text: string): string {
  const phoneLike = /\+?\d[\d\s().-]{6,}\d/g;
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[correo]')
    .replace(
      /(["']?(?:access_token|refresh_token|id_token|token|client_secret|secret|password|authorization|api[_-]?key)["']?\s*[=:]\s*["']?)([^"',;\s}]+)/gi,
      '$1[secreto]',
    )
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[token]')
    .replace(phoneLike, (match) => {
      const digits = match.replace(/\D/g, '');
      return digits.length >= 8 ? '[número]' : match;
    })
    .replace(/[A-Z]:\\Users\\[^\\\s]+/gi, '[ruta-usuario]')
    .replace(/\/(?:home|Users)\/[^\/\s]+/g, '[ruta-usuario]');
}

export class RotatingFileLogger {
  private readonly fileName: string;
  private readonly maxBytes: number;
  private readonly maxFiles: number;
  private readonly resolveLogsDir: () => string;

  constructor(options: RotatingFileLoggerOptions) {
    this.resolveLogsDir =
      typeof options.logsDir === 'function' ? options.logsDir : () => options.logsDir as string;
    this.fileName = options.fileName ?? 'seresta.log';
    this.maxBytes = Math.max(256, options.maxBytes ?? DEFAULT_MAX_BYTES);
    this.maxFiles = Math.max(0, options.maxFiles ?? DEFAULT_MAX_FILES);
  }

  getLogFilePath(): string {
    return join(this.resolveLogsDir(), this.fileName);
  }

  private archivePath(index: number): string {
    return `${this.getLogFilePath()}.${index}`;
  }

  private rotateIfNeeded(incomingBytes: number): void {
    const currentPath = this.getLogFilePath();
    if (!existsSync(currentPath)) return;
    const currentSize = statSync(currentPath).size;
    if (currentSize + incomingBytes <= this.maxBytes) return;

    if (this.maxFiles === 0) {
      unlinkSync(currentPath);
      return;
    }

    const oldest = this.archivePath(this.maxFiles);
    if (existsSync(oldest)) unlinkSync(oldest);
    for (let index = this.maxFiles - 1; index >= 1; index -= 1) {
      const source = this.archivePath(index);
      if (existsSync(source)) renameSync(source, this.archivePath(index + 1));
    }
    renameSync(currentPath, this.archivePath(1));
  }

  log(level: LogLevel, message: string): void {
    try {
      const safeMessage = redactSensitiveText(message).slice(0, MAX_MESSAGE_LENGTH);
      const line = `[${new Date().toISOString()}] [${level}] ${safeMessage}\n`;
      const logsDir = this.resolveLogsDir();
      mkdirSync(logsDir, { recursive: true });
      this.rotateIfNeeded(Buffer.byteLength(line, 'utf8'));
      appendFileSync(this.getLogFilePath(), line, 'utf8');
    } catch {
      // El registro nunca debe tumbar la app ni el runtime.
    }
  }

  error(label: string, error: unknown): void {
    const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
    this.log('error', `${label}: ${detail}`);
  }
}
