import type { OwnerProfile } from '../../domain/types';
import { ActionButton, StatusBadge, SurfaceCard } from '../../widgets';

export interface LocalWorkspaceProps {
  owner: OwnerProfile;
}

export function LocalWorkspace({ owner }: LocalWorkspaceProps) {
  const localEnrollment = owner.enrollments.find((e) => e.modality === 'local');

  return (
    <div className="grid-2">
      <SurfaceCard
        title="Seresta Local · Licencia y Descarga (.exe)"
        subtitle="En esta modalidad toda la configuración de tu negocio, WhatsApp y Google Calendar vive dentro de tu propio computador Windows."
        highlighted
        headerRight={
          <StatusBadge tone="info">
            Estado: {localEnrollment?.status ?? 'Explorando'}
          </StatusBadge>
        }
      >
        <div className="form-stack" style={{ fontSize: '0.9rem' }}>
          <div className="item-row-card">
            <strong>Titular de la cuenta</strong>
            <div>
              {owner.displayName} ({owner.email})
            </div>
          </div>

          <div className="item-row-card">
            <strong>Clave de licencia y facturación</strong>
            <div style={{ color: 'var(--text-secondary)' }}>
              En la etapa de planes y pagos (Fase 8) aquí podrás activar o
              renovar tu licencia y copiar tu código de activación para la app
              de escritorio.
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            <ActionButton
              variant="primary"
              disabled
              title="Se habilitará al publicar el paquete firmado del instalador Electron"
            >
              Descargar Seresta-Local-Setup.exe (Próximamente)
            </ActionButton>
          </div>
        </div>
      </SurfaceCard>

      <SurfaceCard
        title="¿Cómo funciona Seresta Local paso a paso?"
        subtitle="No necesitas llenar formularios de horarios en esta web."
      >
        <ol
          style={{
            margin: 0,
            paddingLeft: '1.2rem',
            fontSize: '0.9rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
          }}
        >
          <li>
            Descargas e instalas el archivo <code>.exe</code> en el computador
            Windows de tu negocio.
          </li>
          <li>
            Abres Seresta Local: el asistente integrado te pedirá tu rubro,
            servicios, equipo y horarios.
          </li>
          <li>
            Vinculas tu sesión de WhatsApp escaneando el QR en pantalla y
            autorizas tu Google Calendar localmente.
          </li>
        </ol>
      </SurfaceCard>
    </div>
  );
}
