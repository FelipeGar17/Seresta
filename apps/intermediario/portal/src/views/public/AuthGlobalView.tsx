import { useState, type FormEvent } from 'react';
import { ApiClientError, portalApi } from '../../domain/api-client';
import type { OwnerProfile, SerestaModality } from '../../domain/types';
import {
  ActionButton,
  FormField,
  ModalitySwitcher,
  SerestaAvatarGuide,
  SurfaceCard,
} from '../../widgets';

export interface AuthGlobalViewProps {
  initialMode: 'login' | 'register';
  initialModality: SerestaModality;
  onAuthenticated: (owner: OwnerProfile, modality: SerestaModality) => void;
  onBackHome: () => void;
}

export function AuthGlobalView({
  initialMode,
  initialModality,
  onAuthenticated,
  onBackHome,
}: AuthGlobalViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [preferredModality, setPreferredModality] =
    useState<SerestaModality>(initialModality);

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneE164, setPhoneE164] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setLoading(true);

    try {
      if (mode === 'register') {
        const { owner } = await portalApi.register({
          email,
          password,
          displayName,
          ...(phoneE164.trim() ? { phoneE164: phoneE164.trim() } : {}),
          preferredModality,
        });
        onAuthenticated(owner, owner.preferredModality);
      } else {
        const { owner } = await portalApi.login({ email, password });
        onAuthenticated(owner, owner.preferredModality);
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('No se pudo conectar con la API del portal.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page-container" style={{ maxWidth: 640 }}>
      <div>
        <ActionButton variant="ghost" size="sm" onClick={onBackHome}>
          ← Volver al inicio
        </ActionButton>
      </div>

      <SerestaAvatarGuide contextKey="auth-global" />

      <SurfaceCard
        title={
          mode === 'register'
            ? 'Crear cuenta global Seresta'
            : 'Iniciar sesión en Seresta'
        }
        subtitle="Con una sola cuenta accedes a Seresta Local, Seresta Intermediaria y Seresta."
      >
        <form className="form-stack" onSubmit={handleSubmit}>
          <div className="pill-tabs" style={{ alignSelf: 'flex-start' }}>
            <button
              type="button"
              className={`pill-tab ${mode === 'login' ? 'pill-tab--active' : ''}`}
              onClick={() => {
                setMode('login');
                setErrorMessage(null);
              }}
            >
              Ya tengo cuenta
            </button>
            <button
              type="button"
              className={`pill-tab ${mode === 'register' ? 'pill-tab--active' : ''}`}
              onClick={() => {
                setMode('register');
                setErrorMessage(null);
              }}
            >
              Registrarme gratis
            </button>
          </div>

          {mode === 'register' && (
            <>
              <FormField
                label="¿Con qué modalidad quieres empezar?"
                hint="Podrás explorar o activar las demás modalidades desde tu panel cuando quieras."
              >
                <ModalitySwitcher
                  activeModality={preferredModality}
                  onSelect={setPreferredModality}
                  labels={{
                    local: 'Local (.exe)',
                    intermediaria: 'Intermediaria (Nube)',
                    seresta: 'Seresta (Número propio)',
                  }}
                />
              </FormField>

              <FormField
                label="Tu nombre completo"
                htmlFor="auth-display-name"
              >
                <input
                  id="auth-display-name"
                  type="text"
                  required
                  className="form-input"
                  placeholder="Ej. Felipe Morales"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </FormField>
            </>
          )}

          <FormField label="Correo electrónico" htmlFor="auth-email">
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              className="form-input"
              placeholder="propietario@tunegocio.co"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </FormField>

          {mode === 'register' && (
            <FormField
              label="Tu celular WhatsApp (opcional)"
              htmlFor="auth-phone"
              hint="Se usará más adelante para vincular avisos de propietario (+57...)."
            >
              <input
                id="auth-phone"
                type="tel"
                className="form-input"
                placeholder="+573001234567"
                value={phoneE164}
                onChange={(e) => setPhoneE164(e.target.value)}
              />
            </FormField>
          )}

          <FormField
            label="Contraseña"
            htmlFor="auth-password"
            hint={mode === 'register' ? 'Mínimo 8 caracteres.' : undefined}
          >
            <input
              id="auth-password"
              type="password"
              required
              minLength={8}
              autoComplete={
                mode === 'register' ? 'new-password' : 'current-password'
              }
              className="form-input"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </FormField>

          {errorMessage && (
            <div className="alert-banner alert-banner--error" role="alert">
              {errorMessage}
            </div>
          )}

          <ActionButton type="submit" variant="primary" loading={loading}>
            {mode === 'register'
              ? 'Crear cuenta y abrir mi panel'
              : 'Entrar a mi panel Seresta'}
          </ActionButton>
        </form>
      </SurfaceCard>
    </div>
  );
}
