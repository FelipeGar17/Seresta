import { useEffect, useState } from 'react';
import { ApiClientError, portalApi } from '../../domain/api-client';
import {
  createDraftFromProfile,
  draftFromPortalBusinessView,
  serializeDraftToExternalConfig,
} from '../../domain/default-business-draft';
import type {
  AvatarPose,
  BusinessDraftModel,
  BusinessProfileCatalog,
  BusinessType,
  PortalBusinessView,
  StaffMemberDraft,
} from '../../domain/types';
import {
  ActionButton,
  FormField,
  HoursScheduleEditor,
  ModalDialog,
  QrShareCard,
  StatusBadge,
  SurfaceCard,
} from '../../widgets';

export interface IntermediariaWorkspaceProps {
  profiles: readonly BusinessProfileCatalog[];
  initialBusiness: PortalBusinessView | null;
  onBusinessSaved: (view: PortalBusinessView) => void;
  onNotifyAvatar: (bubble: {
    pose: AvatarPose;
    title: string;
    message: string;
  }) => void;
}

type WorkspaceTab =
  | 'overview'
  | 'identity'
  | 'services'
  | 'staff'
  | 'schedule'
  | 'share-qr';

export function IntermediariaWorkspace({
  profiles,
  initialBusiness,
  onBusinessSaved,
  onNotifyAvatar,
}: IntermediariaWorkspaceProps) {
  const defaultProfile =
    profiles.find((p) => p.type === 'barberia') ?? profiles[0];

  const [businessView, setBusinessView] = useState<PortalBusinessView | null>(
    initialBusiness,
  );
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    initialBusiness ? 'overview' : 'identity',
  );
  const [draft, setDraft] = useState<BusinessDraftModel>(() =>
    initialBusiness
      ? draftFromPortalBusinessView(initialBusiness)
      : createDraftFromProfile(
          defaultProfile ?? {
            type: 'barberia',
            displayName: 'Barbería',
            staffLabel: { singular: 'barbero', plural: 'barberos' },
            staffEmoji: '💈',
            serviceEmoji: '✂️',
            suggestedServices: [],
          },
        ),
  );

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  // Estado para modal de eliminación permanente (Baja Segura Sección 3)
  const [staffToDelete, setStaffToDelete] = useState<StaffMemberDraft | null>(
    null,
  );
  const [confirmIrreversible, setConfirmIrreversible] = useState(false);
  const [deleteGoogleCalendar, setDeleteGoogleCalendar] = useState(false);
  const [deletingStaff, setDeletingStaff] = useState(false);

  useEffect(() => {
    setBusinessView(initialBusiness);
    if (initialBusiness) {
      setDraft(draftFromPortalBusinessView(initialBusiness));
    }
  }, [initialBusiness]);

  const staffSingular = draft.etiquetaProfesional.singular || 'profesional';
  const staffPlural = draft.etiquetaProfesional.plural || 'profesionales';

  const handleSelectBusinessType = (nextType: BusinessType) => {
    const profile = profiles.find((p) => p.type === nextType);
    if (!profile) return;

    const shouldLoadTemplateServices =
      !businessView ||
      window.confirm(
        `¿Deseas reemplazar la lista de servicios actual por los servicios sugeridos para «${profile.displayName}»? (Pulsa Cancelar para conservar tus servicios actuales y cambiar solo el rubro y etiquetas).`,
      );

    setDraft((prev) => ({
      ...prev,
      tipoNegocio: nextType,
      etiquetaProfesional: {
        singular: profile.staffLabel.singular,
        plural: profile.staffLabel.plural,
      },
      servicios: shouldLoadTemplateServices
        ? profile.suggestedServices.map((srv) => ({
            id: srv.id,
            nombre: srv.name,
            aliasesText: srv.aliases.join(', '),
            precio: srv.suggestedPriceCop,
            duracionMinutos: srv.durationMinutes,
            activo: true,
          }))
        : prev.servicios,
    }));
  };

  const handleSaveAll = async () => {
    setFeedback(null);
    setSaving(true);
    try {
      const externalConfig = serializeDraftToExternalConfig(draft);
      const { businessView: saved } =
        await portalApi.saveIntermediariaBusiness({
          city: draft.city,
          active: draft.active,
          ...(draft.routingCode.trim()
            ? { routingCode: draft.routingCode.trim() }
            : {}),
          config: externalConfig,
        });

      setBusinessView(saved);
      setDraft(draftFromPortalBusinessView(saved));
      onBusinessSaved(saved);
      setFeedback({
        kind: 'success',
        text: 'Configuración validada con el núcleo y guardada en Seresta Intermediaria.',
      });
      onNotifyAvatar({
        pose: 'celebracion',
        title: '¡Tu local quedó guardado y validado!',
        message: `Código público activo: ${saved.routingCode}. Ya puedes revisar tu enlace wa.me y descargar tu código QR.`,
      });
    } catch (error) {
      const text =
        error instanceof ApiClientError
          ? error.message
          : 'Error inesperado al guardar el negocio.';
      setFeedback({ kind: 'error', text });
      onNotifyAvatar({
        pose: 'error',
        title: 'Revisemos un campo antes de guardar',
        message: text,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggleSavedStaff = async (member: StaffMemberDraft) => {
    if (!businessView) {
      // Aún es borrador local sin guardar en D1
      setDraft((prev) => ({
        ...prev,
        barberos: prev.barberos.map((b) =>
          b.id === member.id ? { ...b, activo: !b.activo } : b,
        ),
      }));
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { businessView: updated } = await portalApi.setStaffStatus(
        member.id,
        !member.activo,
      );
      setBusinessView(updated);
      setDraft(draftFromPortalBusinessView(updated));
      onBusinessSaved(updated);
      setFeedback({
        kind: 'success',
        text: !member.activo
          ? `${member.nombre} volvió a estar activo para recibir citas.`
          : `${member.nombre} fue archivado de forma segura (historial y calendario conservados).`,
      });
    } catch (error) {
      setFeedback({
        kind: 'error',
        text:
          error instanceof ApiClientError
            ? error.message
            : 'No se pudo cambiar el estado del profesional.',
      });
    } finally {
      setSaving(false);
    }
  };

  const openPermanentDeleteModal = (member: StaffMemberDraft) => {
    const existsInSavedBusiness = businessView?.business.barbers?.some(
      (b) => b.id === member.id,
    );
    if (!existsInSavedBusiness) {
      // Fila nueva que aún no existe en D1
      setDraft((prev) => ({
        ...prev,
        barberos: prev.barberos.filter((b) => b.id !== member.id),
      }));
      return;
    }
    setStaffToDelete(member);
    setConfirmIrreversible(false);
    setDeleteGoogleCalendar(false); // Desmarcado por defecto (regla obligatoria)
  };

  const executePermanentDelete = async () => {
    if (!staffToDelete) return;
    setDeletingStaff(true);
    setFeedback(null);
    try {
      const { businessView: updated, calendarDecision } =
        await portalApi.deleteStaffPermanently(staffToDelete.id, {
          confirmIrreversibleRemoval: confirmIrreversible,
          deleteGoogleCalendarPermanently: deleteGoogleCalendar,
        });
      setBusinessView(updated);
      setDraft(draftFromPortalBusinessView(updated));
      onBusinessSaved(updated);
      setStaffToDelete(null);
      setFeedback({
        kind: 'success',
        text: `Se eliminó permanentemente a ${staffToDelete.nombre} (${
          calendarDecision === 'preserve-calendar'
            ? 'calendario conservado por seguridad'
            : 'calendario marcado para baja al conectar Google'
        }).`,
      });
    } catch (error) {
      const text =
        error instanceof ApiClientError
          ? error.message
          : 'No se pudo eliminar permanentemente.';
      setFeedback({ kind: 'error', text });
      setStaffToDelete(null);
      onNotifyAvatar({
        pose: 'pensando',
        title: 'Protección de agenda activada',
        message: text,
      });
    } finally {
      setDeletingStaff(false);
    }
  };

  return (
    <div className="form-stack">
      <div className="pill-tabs">
        {(
          [
            ['overview', '1. Estado general'],
            ['identity', '2. Local y Rubro'],
            ['services', '3. Servicios y Precios'],
            ['staff', `4. Equipo (${staffPlural})`],
            ['schedule', '5. Horarios y Cierres'],
            ['share-qr', '6. Enlace wa.me y QR'],
          ] as const
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            className={`pill-tab ${activeTab === tabKey ? 'pill-tab--active' : ''}`}
            onClick={() => setActiveTab(tabKey)}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`alert-banner ${
            feedback.kind === 'error'
              ? 'alert-banner--error'
              : 'alert-banner--success'
          }`}
          role="status"
        >
          {feedback.text}
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="grid-2">
          <SurfaceCard
            title="Estado de integraciones de tu local"
            subtitle="Resumen operativo en tiempo real de Seresta Intermediaria."
            headerRight={
              businessView ? (
                <StatusBadge
                  tone={businessView.active ? 'success' : 'warning'}
                >
                  {businessView.active ? 'Local Activo' : 'Local Pausado'}
                </StatusBadge>
              ) : (
                <StatusBadge tone="warning">Pendiente de alta</StatusBadge>
              )
            }
          >
            {!businessView ? (
              <div className="form-stack">
                <p style={{ margin: 0, fontSize: '0.9rem' }}>
                  Aún no has guardado los datos de tu local. Completa el paso
                  «2. Local y Rubro» para obtener tu enlace `wa.me` y código QR.
                </p>
                <div>
                  <ActionButton
                    variant="primary"
                    onClick={() => setActiveTab('identity')}
                  >
                    Comenzar alta multi-rubro →
                  </ActionButton>
                </div>
              </div>
            ) : (
              <div className="form-stack" style={{ fontSize: '0.9rem' }}>
                <div className="item-row-card">
                  <strong>Negocio y catálogo</strong>
                  <div>
                    {businessView.business.name} ({businessView.city}) ·{' '}
                    {businessView.integrations.activeServicesCount} servicio(s)
                    activo(s) · {businessView.integrations.activeStaffCount}{' '}
                    {staffPlural} activo(s).
                  </div>
                </div>

                <div className="item-row-card">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <strong>Enrutamiento WhatsApp Central</strong>
                    <StatusBadge
                      tone={
                        businessView.integrations.whatsappRoutingReady
                          ? 'success'
                          : 'warning'
                      }
                    >
                      {businessView.integrations.whatsappRoutingReady
                        ? 'Listo'
                        : 'Faltan servicios/activar'}
                    </StatusBadge>
                  </div>
                  <div>Código público: {businessView.routingCode}</div>
                </div>

                <div className="item-row-card">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <strong>Google Calendar Web (OAuth)</strong>
                    <StatusBadge
                      tone={
                        businessView.integrations.googleCalendarStatus ===
                        'connected'
                          ? 'success'
                          : 'warning'
                      }
                    >
                      {businessView.integrations.googleCalendarStatus ===
                      'connected'
                        ? 'Conectado'
                        : 'Pendiente (Fase 4)'}
                    </StatusBadge>
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    En la Fase 4 conectarás tu cuenta Google con 1 clic para
                    crear un calendario secundario por cada {staffSingular}.
                  </div>
                </div>

                <div className="item-row-card">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <strong>Plan y cupo mensual</strong>
                    <StatusBadge tone="info">Piloto Plan Inicio</StatusBadge>
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    Gestión de suscripción, topes mensuales y recargas lista
                    para conectarse en Fase 8.
                  </div>
                </div>
              </div>
            )}
          </SurfaceCard>

          {businessView && (
            <QrShareCard
              businessName={businessView.business.name}
              routingCode={businessView.routingCode}
              whatsappShareLink={businessView.whatsappShareLink}
              whatsappPrefilledText={businessView.whatsappPrefilledText}
            />
          )}
        </div>
      )}

      {activeTab === 'identity' && (
        <SurfaceCard
          title="Datos del local y selector Multi-Rubro"
          subtitle="Seresta adapta automáticamente el vocabulario del asistente y tus plantillas según tu actividad."
        >
          <div className="form-stack">
            <FormField label="Tipo de negocio (Rubro)">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {profiles.map((profile) => (
                  <ActionButton
                    key={profile.type}
                    size="sm"
                    variant={
                      draft.tipoNegocio === profile.type
                        ? 'primary'
                        : 'secondary'
                    }
                    onClick={() => handleSelectBusinessType(profile.type)}
                  >
                    {profile.staffEmoji} {profile.displayName}
                  </ActionButton>
                ))}
              </div>
            </FormField>

            <div className="grid-2">
              <FormField
                label="Nombre comercial de tu local"
                htmlFor="biz-name"
              >
                <input
                  id="biz-name"
                  type="text"
                  className="form-input"
                  placeholder="Ej. Barbería El Clásico / Odontología Sonrisa"
                  value={draft.nombre}
                  onChange={(e) =>
                    setDraft({ ...draft, nombre: e.target.value })
                  }
                />
              </FormField>

              <FormField
                label="Ciudad en Colombia"
                htmlFor="biz-city"
                hint="Usada para desambiguar si un cliente escribe sin código directo."
              >
                <input
                  id="biz-city"
                  type="text"
                  className="form-input"
                  placeholder="Ej. Bogotá, Medellín, Cali, Bucaramanga"
                  value={draft.city}
                  onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                />
              </FormField>
            </div>

            <div className="grid-2">
              <FormField
                label="¿Cómo llamas a un integrante de tu equipo? (singular)"
                htmlFor="staff-singular"
              >
                <input
                  id="staff-singular"
                  type="text"
                  className="form-input"
                  value={draft.etiquetaProfesional.singular}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      etiquetaProfesional: {
                        ...draft.etiquetaProfesional,
                        singular: e.target.value,
                      },
                    })
                  }
                />
              </FormField>

              <FormField
                label="¿Y en plural?"
                htmlFor="staff-plural"
              >
                <input
                  id="staff-plural"
                  type="text"
                  className="form-input"
                  value={draft.etiquetaProfesional.plural}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      etiquetaProfesional: {
                        ...draft.etiquetaProfesional,
                        plural: e.target.value,
                      },
                    })
                  }
                />
              </FormField>
            </div>

            <div className="grid-3">
              <FormField
                label="Intervalo de agenda (minutos)"
                htmlFor="policy-interval"
              >
                <input
                  id="policy-interval"
                  type="number"
                  min={5}
                  max={240}
                  step={5}
                  className="form-input"
                  value={draft.intervaloAgendaMinutos}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      intervaloAgendaMinutos: Number(e.target.value),
                    })
                  }
                />
              </FormField>

              <FormField
                label="Anticipación mínima (minutos)"
                htmlFor="policy-notice"
              >
                <input
                  id="policy-notice"
                  type="number"
                  min={0}
                  className="form-input"
                  value={draft.anticipacionMinimaMinutos}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      anticipacionMinimaMinutos: Number(e.target.value),
                    })
                  }
                />
              </FormField>

              <FormField
                label="Código público opcional (wa.me)"
                htmlFor="biz-code"
                hint="Si lo dejas vacío generamos uno único automáticamente."
              >
                <input
                  id="biz-code"
                  type="text"
                  className="form-input"
                  placeholder="Ej. BOG-CLASICO-01"
                  value={draft.routingCode}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      routingCode: e.target.value.toUpperCase(),
                    })
                  }
                />
              </FormField>
            </div>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                fontSize: '0.9rem',
                fontWeight: 600,
              }}
            >
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(e) =>
                  setDraft({ ...draft, active: e.target.checked })
                }
              />
              Local visible y activo para recibir mensajes en WhatsApp
            </label>
          </div>
        </SurfaceCard>
      )}

      {activeTab === 'services' && (
        <SurfaceCard
          title="Catálogo de servicios, duraciones y precios (COP)"
          subtitle="El motor conversacional usa los nombres y alias para entender a tus clientes sin inventar servicios."
          headerRight={
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  servicios: [
                    ...prev.servicios,
                    {
                      id: `srv-${Date.now().toString(36)}`,
                      nombre: '',
                      aliasesText: '',
                      precio: 30_000,
                      duracionMinutos: 30,
                      activo: true,
                    },
                  ],
                }))
              }
            >
              + Agregar servicio
            </ActionButton>
          }
        >
          <div className="form-stack">
            {draft.servicios.map((srv, idx) => (
              <div key={srv.id || idx} className="item-row-card">
                <div className="grid-3">
                  <FormField label="Nombre del servicio">
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Ej. Corte clásico"
                      value={srv.nombre}
                      onChange={(e) => {
                        const next = [...draft.servicios];
                        next[idx] = { ...srv, nombre: e.target.value };
                        setDraft({ ...draft, servicios: next });
                      }}
                    />
                  </FormField>

                  <FormField label="Precio (COP)">
                    <input
                      type="number"
                      min={0}
                      step={500}
                      className="form-input"
                      value={srv.precio}
                      onChange={(e) => {
                        const next = [...draft.servicios];
                        next[idx] = { ...srv, precio: Number(e.target.value) };
                        setDraft({ ...draft, servicios: next });
                      }}
                    />
                  </FormField>

                  <FormField label="Duración (minutos)">
                    <input
                      type="number"
                      min={5}
                      step={5}
                      className="form-input"
                      value={srv.duracionMinutos}
                      onChange={(e) => {
                        const next = [...draft.servicios];
                        next[idx] = {
                          ...srv,
                          duracionMinutos: Number(e.target.value),
                        };
                        setDraft({ ...draft, servicios: next });
                      }}
                    />
                  </FormField>
                </div>

                <FormField
                  label="Formas alternativas en que lo piden tus clientes (separadas por coma)"
                  hint="No deben repetirse entre dos servicios distintos."
                >
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Ej. corte, corte caballero"
                    value={srv.aliasesText}
                    onChange={(e) => {
                      const next = [...draft.servicios];
                      next[idx] = { ...srv, aliasesText: e.target.value };
                      setDraft({ ...draft, servicios: next });
                    }}
                  />
                </FormField>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                      fontSize: '0.86rem',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={srv.activo}
                      onChange={(e) => {
                        const next = [...draft.servicios];
                        next[idx] = { ...srv, activo: e.target.checked };
                        setDraft({ ...draft, servicios: next });
                      }}
                    />
                    Servicio activo
                  </label>

                  {draft.servicios.length > 1 && (
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          servicios: draft.servicios.filter(
                            (_, i) => i !== idx,
                          ),
                        })
                      }
                    >
                      Quitar de la lista
                    </ActionButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        </SurfaceCard>
      )}

      {activeTab === 'staff' && (
        <SurfaceCard
          title={`Equipo de ${staffPlural} y política de Baja Segura`}
          subtitle={`Cada ${staffSingular} activo tendrá su propio calendario secundario en tu cuenta de Google (Fase 4).`}
          headerRight={
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  barberos: [
                    ...prev.barberos,
                    {
                      id: `staff-${Date.now().toString(36)}`,
                      nombre: '',
                      activo: true,
                      email: '',
                    },
                  ],
                }))
              }
            >
              + Agregar {staffSingular}
            </ActionButton>
          }
        >
          <div className="form-stack">
            {draft.barberos.length === 0 && (
              <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                Agrega al menos un {staffSingular} para asignar citas por
                agenda individual.
              </p>
            )}

            {draft.barberos.map((member, idx) => (
              <div key={member.id || idx} className="item-row-card">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.5rem',
                  }}
                >
                  <StatusBadge tone={member.activo ? 'success' : 'warning'}>
                    {member.activo
                      ? `Recibe citas (${staffSingular} activo)`
                      : 'Archivado / Pausado (conserva historial)'}
                  </StatusBadge>
                  <span
                    style={{
                      fontSize: '0.76rem',
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    ID: {member.id}
                  </span>
                </div>

                <div className="grid-2">
                  <FormField label={`Nombre del ${staffSingular}`}>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Ej. Cristian Gómez"
                      value={member.nombre}
                      onChange={(e) => {
                        const next = [...draft.barberos];
                        next[idx] = { ...member, nombre: e.target.value };
                        setDraft({ ...draft, barberos: next });
                      }}
                    />
                  </FormField>

                  <FormField
                    label="Correo Google opcional (para lectura de su agenda)"
                  >
                    <input
                      type="email"
                      className="form-input"
                      placeholder="profesional@gmail.com"
                      value={member.email ?? ''}
                      onChange={(e) => {
                        const next = [...draft.barberos];
                        next[idx] = { ...member, email: e.target.value };
                        setDraft({ ...draft, barberos: next });
                      }}
                    />
                  </FormField>
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                    justifyContent: 'flex-end',
                  }}
                >
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    onClick={() => handleArchiveToggleSavedStaff(member)}
                  >
                    {member.activo
                      ? 'Archivar (Baja segura recomendada)'
                      : 'Reactivar para citas'}
                  </ActionButton>
                  <ActionButton
                    variant="danger"
                    size="sm"
                    onClick={() => openPermanentDeleteModal(member)}
                  >
                    Eliminar permanente…
                  </ActionButton>
                </div>
              </div>
            ))}
          </div>
        </SurfaceCard>
      )}

      {activeTab === 'schedule' && (
        <div className="grid-2">
          <SurfaceCard
            title="Horarios semanales multi-tramo"
            subtitle="Puedes definir mañana y tarde por separado para respetar la hora de almuerzo."
          >
            <HoursScheduleEditor
              value={draft.horariosAtencion}
              onChange={(horariosAtencion) =>
                setDraft({ ...draft, horariosAtencion })
              }
            />
          </SurfaceCard>

          <SurfaceCard
            title="Cierres excepcionales y festivos"
            subtitle="Fechas específicas en las que el local no atenderá citas."
            headerRight={
              <ActionButton
                variant="secondary"
                size="sm"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    cierres: [...prev.cierres, { fecha: '', motivo: '' }],
                  }))
                }
              >
                + Agregar fecha
              </ActionButton>
            }
          >
            <div className="form-stack">
              {draft.cierres.length === 0 && (
                <p
                  style={{
                    margin: 0,
                    fontSize: '0.88rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Sin cierres excepcionales registrados.
                </p>
              )}

              {draft.cierres.map((closure, idx) => (
                <div key={idx} className="item-row-card">
                  <FormField label="Fecha (YYYY-MM-DD)">
                    <input
                      type="date"
                      className="form-input"
                      value={closure.fecha}
                      onChange={(e) => {
                        const next = [...draft.cierres];
                        next[idx] = { ...closure, fecha: e.target.value };
                        setDraft({ ...draft, cierres: next });
                      }}
                    />
                  </FormField>
                  <FormField label="Motivo opcional">
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Ej. Festivo nacional / Mantenimiento"
                      value={closure.motivo ?? ''}
                      onChange={(e) => {
                        const next = [...draft.cierres];
                        next[idx] = { ...closure, motivo: e.target.value };
                        setDraft({ ...draft, cierres: next });
                      }}
                    />
                  </FormField>
                  <ActionButton
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        cierres: draft.cierres.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    Quitar fecha
                  </ActionButton>
                </div>
              ))}
            </div>
          </SurfaceCard>
        </div>
      )}

      {activeTab === 'share-qr' && (
        <div>
          {businessView ? (
            <QrShareCard
              businessName={businessView.business.name}
              routingCode={businessView.routingCode}
              whatsappShareLink={businessView.whatsappShareLink}
              whatsappPrefilledText={businessView.whatsappPrefilledText}
            />
          ) : (
            <SurfaceCard
              title="Guarda tu local primero para generar tu enlace wa.me y QR"
              subtitle="Necesitamos validar el nombre y ciudad de tu negocio antes de emitir tu código público único."
            >
              <ActionButton
                variant="primary"
                onClick={() => setActiveTab('identity')}
              >
                Ir a Datos del local →
              </ActionButton>
            </SurfaceCard>
          )}
        </div>
      )}

      <div
        style={{
          position: 'sticky',
          bottom: '0.75rem',
          background: 'rgba(255,255,255,0.95)',
          backdropFilter: 'blur(8px)',
          border: '1px solid var(--brand-border)',
          borderRadius: 'var(--radius-md)',
          padding: '0.75rem 1rem',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <span style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
          Se valida con <code>parseBusinessConfig</code> antes de guardar en{' '}
          <code>business_directory</code>.
        </span>
        <ActionButton
          variant="primary"
          loading={saving}
          onClick={handleSaveAll}
        >
          Guardar configuración del local
        </ActionButton>
      </div>

      {/* Modal de Baja Segura Permanente (Sección 3 del Plan) */}
      <ModalDialog
        open={staffToDelete !== null}
        title={`Eliminar permanentemente a ${staffToDelete?.nombre ?? staffSingular}`}
        onClose={() => setStaffToDelete(null)}
      >
        <div className="form-stack" style={{ fontSize: '0.9rem' }}>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            <strong>Recomendación:</strong> si solo dejó de atender
            temporalmente, cierra este diálogo y usa <em>Archivar</em>. La
            eliminación permanente solo se permite cuando no tiene citas
            futuras confirmadas.
          </p>

          <label
            className="item-row-card"
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: '0.6rem',
            }}
          >
            <input
              type="checkbox"
              checked={deleteGoogleCalendar}
              onChange={(e) => setDeleteGoogleCalendar(e.target.checked)}
            />
            <span>
              <strong>
                Eliminar también su calendario secundario en Google Calendar
              </strong>{' '}
              (desmarcado por defecto: recomendamos dejarlo sin marcar para
              conservar el historial de eventos en tu cuenta Google).
            </span>
          </label>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              fontWeight: 600,
            }}
          >
            <input
              type="checkbox"
              checked={confirmIrreversible}
              onChange={(e) => setConfirmIrreversible(e.target.checked)}
            />
            Entiendo que retirar este registro del local es irreversible.
          </label>

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.5rem',
            }}
          >
            <ActionButton
              variant="secondary"
              onClick={() => setStaffToDelete(null)}
            >
              Cancelar (conservar)
            </ActionButton>
            <ActionButton
              variant="danger"
              disabled={!confirmIrreversible}
              loading={deletingStaff}
              onClick={executePermanentDelete}
            >
              Confirmar eliminación permanente
            </ActionButton>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
