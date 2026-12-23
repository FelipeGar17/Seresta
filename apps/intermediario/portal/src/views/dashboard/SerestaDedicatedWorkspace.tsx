import type { OwnerProfile } from '../../domain/types';
import { StatusBadge, SurfaceCard } from '../../widgets';

export interface SerestaDedicatedWorkspaceProps {
  owner: OwnerProfile;
}

export function SerestaDedicatedWorkspace({
  owner,
}: SerestaDedicatedWorkspaceProps) {
  return (
    <div className="grid-2">
      <SurfaceCard
        title="Seresta · Edición con tu propio número (Base preparada)"
        subtitle="Conecta tu propio número de WhatsApp Business Platform directamente a nuestro motor en la nube."
        headerRight={<StatusBadge tone="warning">Próxima etapa</StatusBadge>}
      >
        <div className="form-stack" style={{ fontSize: '0.9rem' }}>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            Tu cuenta global (<strong>{owner.email}</strong>) ya está preparada
            en nuestra base de datos para soportar esta modalidad sin crear un
            usuario nuevo.
          </p>

          <div className="item-row-card">
            <strong>Flujo previsto en esta sección:</strong>
            <ol
              style={{
                margin: '0.4rem 0 0',
                paddingLeft: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.3rem',
              }}
            >
              <li>
                Autorización oficial con Meta Business (Embedded Signup /
                WhatsApp Coexistence).
              </li>
              <li>
                Vinculación del <code>phone_number_id</code> propio de tu marca
                al motor multi-tenant de Seresta.
              </li>
              <li>
                Migración transparente de tu catálogo, equipo y Google Calendar
                si vienes desde Seresta Intermediaria.
              </li>
            </ol>
          </div>
        </div>
      </SurfaceCard>

      <SurfaceCard
        title="¿Quieres empezar a recibir citas hoy mismo en la nube?"
        subtitle="Mientras habilitamos permisos directos de Meta para números propios, puedes operar 24/7 con Seresta Intermediaria."
      >
        <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
          Cambia arriba a la pestaña <strong>Seresta Intermediaria (Nube)</strong>{' '}
          para configurar tu negocio ahora mismo y obtener tu enlace y código
          QR oficial. Todo el catálogo y calendarios que configures allí te
          servirán después.
        </p>
      </SurfaceCard>
    </div>
  );
}
