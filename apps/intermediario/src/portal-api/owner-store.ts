import type { D1Database } from '../index.js';
import {
  hashPassword,
  issueSignedSessionToken,
  SESSION_TTL_MS,
  verifyPassword,
  verifySignedSessionToken,
} from './crypto-auth.js';
import type {
  ModalityEnrollment,
  ModalityEnrollmentStatus,
  OwnerProfile,
  SerestaModality,
} from './types.js';

const VALID_MODALITIES = new Set<SerestaModality>([
  'local',
  'intermediaria',
  'seresta',
]);

export const isSerestaModality = (value: unknown): value is SerestaModality =>
  typeof value === 'string' && VALID_MODALITIES.has(value as SerestaModality);

export class PortalAuthError extends Error {
  constructor(
    public readonly code:
      | 'invalid-input'
      | 'email-already-registered'
      | 'invalid-credentials'
      | 'unauthorized',
    message: string,
  ) {
    super(message);
    this.name = 'PortalAuthError';
  }
}

interface OwnerAccountRow {
  owner_id: string;
  email: string;
  display_name: string;
  phone_e164: string | null;
  password_hash: string;
  password_salt: string;
  preferred_modality: string;
  created_at: string;
}

interface EnrollmentRow {
  modality: string;
  status: string;
  plan_code: string;
  metadata_json: string;
  updated_at: string;
}

interface SessionLookupRow {
  owner_id: string;
  expires_at: string;
}

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const validateEmail = (email: string): string => {
  const normalized = normalizeEmail(email);
  if (
    normalized.length < 5 ||
    normalized.length > 180 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized)
  ) {
    throw new PortalAuthError('invalid-input', 'Ingresa un correo electrónico válido.');
  }
  return normalized;
};

const validatePassword = (password: string): void => {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new PortalAuthError(
      'invalid-input',
      'La contraseña debe tener entre 8 y 128 caracteres.',
    );
  }
};

const validateDisplayName = (name: string): string => {
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 100) {
    throw new PortalAuthError(
      'invalid-input',
      'Ingresa tu nombre (entre 2 y 100 caracteres).',
    );
  }
  return trimmed;
};

const validateOptionalPhone = (phone?: string): string | null => {
  if (phone === undefined || phone.trim() === '') return null;
  const cleaned = phone.trim().replace(/[\s()-]/gu, '');
  if (!/^\+?\d{7,15}$/u.test(cleaned)) {
    throw new PortalAuthError(
      'invalid-input',
      'El teléfono debe contener entre 7 y 15 dígitos (ej. +573001234567).',
    );
  }
  return cleaned;
};

const defaultStatusForModality = (
  modality: SerestaModality,
): ModalityEnrollmentStatus =>
  modality === 'seresta' ? 'waitlist' : 'onboarding';

export class D1OwnerStore {
  constructor(
    private readonly db: D1Database,
    private readonly sessionSecret: string,
  ) {}

  async registerOwner(input: {
    email: string;
    password: string;
    displayName: string;
    phoneE164?: string;
    preferredModality?: SerestaModality;
  }): Promise<{ owner: OwnerProfile; sessionToken: string }> {
    const email = validateEmail(input.email);
    validatePassword(input.password);
    const displayName = validateDisplayName(input.displayName);
    const phoneE164 = validateOptionalPhone(input.phoneE164);
    const preferredModality: SerestaModality =
      input.preferredModality && isSerestaModality(input.preferredModality)
        ? input.preferredModality
        : 'intermediaria';

    const existing = await this.db
      .prepare('SELECT owner_id FROM owner_accounts WHERE email = ?')
      .bind(email)
      .first<{ owner_id: string }>();
    if (existing) {
      throw new PortalAuthError(
        'email-already-registered',
        'Ya existe una cuenta Seresta con este correo electrónico.',
      );
    }

    const ownerId = `own_${crypto.randomUUID().replaceAll('-', '')}`;
    const nowIso = new Date().toISOString();
    const { passwordHash, passwordSalt } = await hashPassword(input.password);

    const created = await this.db
      .prepare(
        `INSERT INTO owner_accounts (
          owner_id, email, display_name, phone_e164,
          password_hash, password_salt, preferred_modality,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        ownerId,
        email,
        displayName,
        phoneE164,
        passwordHash,
        passwordSalt,
        preferredModality,
        nowIso,
        nowIso,
      )
      .run();

    if (!created.success) {
      throw new Error('No se pudo registrar la cuenta en D1.');
    }

    await this.upsertModalityEnrollment(
      ownerId,
      preferredModality,
      defaultStatusForModality(preferredModality),
      'starter',
      {},
    );

    const sessionToken = await this.createSession(ownerId);
    const owner = await this.getOwnerById(ownerId);
    if (!owner) {
      throw new Error('No se pudo cargar el perfil recién creado.');
    }
    return { owner, sessionToken };
  }

  async loginOwner(input: {
    email: string;
    password: string;
  }): Promise<{ owner: OwnerProfile; sessionToken: string }> {
    const email = normalizeEmail(input.email);
    const row = await this.db
      .prepare(
        `SELECT owner_id, email, display_name, phone_e164,
                password_hash, password_salt, preferred_modality, created_at
         FROM owner_accounts
         WHERE email = ?`,
      )
      .bind(email)
      .first<OwnerAccountRow>();

    if (!row) {
      throw new PortalAuthError(
        'invalid-credentials',
        'Correo o contraseña incorrectos.',
      );
    }

    const valid = await verifyPassword(
      input.password,
      row.password_hash,
      row.password_salt,
    );
    if (!valid) {
      throw new PortalAuthError(
        'invalid-credentials',
        'Correo o contraseña incorrectos.',
      );
    }

    const sessionToken = await this.createSession(row.owner_id);
    const owner = await this.getOwnerById(row.owner_id);
    if (!owner) {
      throw new PortalAuthError('unauthorized', 'Cuenta no encontrada.');
    }
    return { owner, sessionToken };
  }

  async authenticateSessionToken(
    rawToken: string | null,
    now = new Date(),
  ): Promise<OwnerProfile | null> {
    if (!rawToken) return null;
    const sessionIdHash = await verifySignedSessionToken(
      rawToken,
      this.sessionSecret,
    );
    if (!sessionIdHash) return null;

    const session = await this.db
      .prepare(
        `SELECT owner_id, expires_at
         FROM owner_sessions
         WHERE session_id_hash = ?`,
      )
      .bind(sessionIdHash)
      .first<SessionLookupRow>();

    if (!session) return null;
    const expiresAt = new Date(session.expires_at);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) {
      await this.db
        .prepare('DELETE FROM owner_sessions WHERE session_id_hash = ?')
        .bind(sessionIdHash)
        .run();
      return null;
    }

    await this.db
      .prepare(
        'UPDATE owner_sessions SET last_seen_at = ? WHERE session_id_hash = ?',
      )
      .bind(now.toISOString(), sessionIdHash)
      .run();

    return this.getOwnerById(session.owner_id);
  }

  async revokeSessionToken(rawToken: string | null): Promise<void> {
    if (!rawToken) return;
    const sessionIdHash = await verifySignedSessionToken(
      rawToken,
      this.sessionSecret,
    );
    if (!sessionIdHash) return;
    await this.db
      .prepare('DELETE FROM owner_sessions WHERE session_id_hash = ?')
      .bind(sessionIdHash)
      .run();
  }

  async setPreferredModality(
    ownerId: string,
    modality: SerestaModality,
  ): Promise<OwnerProfile> {
    const nowIso = new Date().toISOString();
    await this.db
      .prepare(
        'UPDATE owner_accounts SET preferred_modality = ?, updated_at = ? WHERE owner_id = ?',
      )
      .bind(modality, nowIso, ownerId)
      .run();

    const enrollments = await this.listEnrollments(ownerId);
    const hasEnrollment = enrollments.some((e) => e.modality === modality);
    if (!hasEnrollment) {
      await this.upsertModalityEnrollment(
        ownerId,
        modality,
        defaultStatusForModality(modality),
        'starter',
        {},
      );
    }

    const updated = await this.getOwnerById(ownerId);
    if (!updated) {
      throw new PortalAuthError('unauthorized', 'Cuenta no encontrada.');
    }
    return updated;
  }

  async upsertModalityEnrollment(
    ownerId: string,
    modality: SerestaModality,
    status: ModalityEnrollmentStatus,
    planCode = 'starter',
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    await this.db
      .prepare(
        `INSERT INTO owner_modality_enrollments (
          owner_id, modality, status, plan_code, metadata_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(owner_id, modality) DO UPDATE SET
          status = excluded.status,
          plan_code = excluded.plan_code,
          metadata_json = excluded.metadata_json,
          updated_at = excluded.updated_at`,
      )
      .bind(
        ownerId,
        modality,
        status,
        planCode,
        JSON.stringify(metadata),
        nowIso,
      )
      .run();
  }

  async getOwnerById(ownerId: string): Promise<OwnerProfile | null> {
    const row = await this.db
      .prepare(
        `SELECT owner_id, email, display_name, phone_e164,
                password_hash, password_salt, preferred_modality, created_at
         FROM owner_accounts
         WHERE owner_id = ?`,
      )
      .bind(ownerId)
      .first<OwnerAccountRow>();

    if (!row) return null;
    const enrollments = await this.listEnrollments(ownerId);
    const preferred = isSerestaModality(row.preferred_modality)
      ? row.preferred_modality
      : 'intermediaria';

    return {
      ownerId: row.owner_id,
      email: row.email,
      displayName: row.display_name,
      ...(row.phone_e164 ? { phoneE164: row.phone_e164 } : {}),
      preferredModality: preferred,
      enrollments,
      createdAt: row.created_at,
    };
  }

  private async listEnrollments(ownerId: string): Promise<ModalityEnrollment[]> {
    const result = await this.db
      .prepare(
        `SELECT modality, status, plan_code, metadata_json, updated_at
         FROM owner_modality_enrollments
         WHERE owner_id = ?
         ORDER BY modality`,
      )
      .bind(ownerId)
      .all<EnrollmentRow>();

    if (!result.success || !result.results) return [];
    return result.results
      .filter((row) => isSerestaModality(row.modality))
      .map((row) => {
        let metadata: Record<string, unknown> = {};
        try {
          const parsed: unknown = JSON.parse(row.metadata_json);
          if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            metadata = parsed as Record<string, unknown>;
          }
        } catch {
          metadata = {};
        }
        return {
          modality: row.modality as SerestaModality,
          status: row.status as ModalityEnrollmentStatus,
          planCode: row.plan_code,
          metadata,
          updatedAt: row.updated_at,
        };
      });
  }

  private async createSession(ownerId: string, now = new Date()): Promise<string> {
    const { rawToken, sessionIdHash } = await issueSignedSessionToken(
      this.sessionSecret,
    );
    const nowIso = now.toISOString();
    const expiresIso = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

    await this.db
      .prepare('DELETE FROM owner_sessions WHERE expires_at <= ?')
      .bind(nowIso)
      .run();

    const saved = await this.db
      .prepare(
        `INSERT INTO owner_sessions (
          session_id_hash, owner_id, expires_at, created_at, last_seen_at
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(sessionIdHash, ownerId, expiresIso, nowIso, nowIso)
      .run();

    if (!saved.success) {
      throw new Error('No se pudo crear la sesión del propietario.');
    }
    return rawToken;
  }
}
