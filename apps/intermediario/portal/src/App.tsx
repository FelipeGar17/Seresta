import { useEffect, useState } from 'react';
import { portalApi } from './domain/api-client';
import type {
  AvatarPose,
  OwnerProfile,
  PortalBusinessView,
  PublicCatalogPayload,
  SerestaModality,
} from './domain/types';
import { DashboardShell, SceneStage } from './widgets';
import { IntermediariaWorkspace } from './views/dashboard/IntermediariaWorkspace';
import { LocalWorkspace } from './views/dashboard/LocalWorkspace';
import { SerestaDedicatedWorkspace } from './views/dashboard/SerestaDedicatedWorkspace';
import { AuthGlobalView } from './views/public/AuthGlobalView';
import { LandingHomeView } from './views/public/LandingHomeView';
import { ModalityDetailView } from './views/public/ModalityDetailView';
import { PublicNavbar } from './views/public/PublicNavbar';

type PortalRoute =
  | { kind: 'landing-home' }
  | { kind: 'modality-detail'; modality: SerestaModality }
  | {
      kind: 'auth';
      mode: 'login' | 'register';
      modality: SerestaModality;
    }
  | { kind: 'dashboard' };

const FALLBACK_CATALOG: PublicCatalogPayload = {
  modalities: [
    {
      id: 'local',
      name: 'Seresta Local',
      tagline: 'Tu asistente corriendo en el computador Windows de tu negocio',
      availability: 'available',
      idealFor: 'Negocios con computador en recepción.',
      highlights: [
        'Instalador .exe con asistente guiado',
        'Conexión local con WhatsApp y Google Calendar',
      ],
      portalCapabilities: ['Cuenta global, licencia y descarga del .exe'],
    },
    {
      id: 'intermediaria',
      name: 'Seresta Intermediaria',
      tagline: 'Atención 24/7 en la nube sin computador encendido',
      availability: 'available',
      idealFor: 'Negocios de citas en Colombia que quieren activar en minutos.',
      highlights: [
        'Multi-rubro con calendario individual por profesional',
        'Enlace wa.me y código QR exclusivo para tu local',
      ],
      portalCapabilities: [
        'Registro completo de local, equipo, servicios y horarios',
      ],
    },
    {
      id: 'seresta',
      name: 'Seresta',
      tagline: 'Motor en la nube conectado a tu propio número oficial',
      availability: 'foundation-ready',
      idealFor: 'Negocios que vincularán su propio número en Meta Business.',
      highlights: ['Permisos Meta Business + número propio conectado al motor'],
      portalCapabilities: ['Base arquitectónica lista en tu cuenta global'],
    },
  ],
  businessTypes: ['barberia'],
  profiles: [
    {
      type: 'barberia',
      displayName: 'Barbería',
      staffLabel: { singular: 'barbero', plural: 'barberos' },
      staffEmoji: '💈',
      serviceEmoji: '✂️',
      suggestedServices: [
        {
          id: 'corte-cabello',
          name: 'Corte de cabello',
          aliases: ['corte'],
          durationMinutes: 30,
          suggestedPriceCop: 25_000,
        },
      ],
    },
  ],
};

export function App() {
  const [showIntroCurtain, setShowIntroCurtain] = useState(true);
  const [catalog, setCatalog] =
    useState<PublicCatalogPayload>(FALLBACK_CATALOG);
  const [owner, setOwner] = useState<OwnerProfile | null>(null);
  const [activeModality, setActiveModality] =
    useState<SerestaModality>('intermediaria');
  const [intermediariaBusiness, setIntermediariaBusiness] =
    useState<PortalBusinessView | null>(null);
  const [route, setRoute] = useState<PortalRoute>({ kind: 'landing-home' });
  const [guideOverride, setGuideOverride] = useState<{
    pose: AvatarPose;
    title: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    let mounted = true;
    const minIntroTimer = new Promise((resolve) => setTimeout(resolve, 850));

    Promise.all([
      portalApi.getCatalog().catch(() => null),
      portalApi.getSession().catch(() => null),
      minIntroTimer,
    ]).then(([catalogResp, sessionResp]) => {
      if (!mounted) return;
      if (catalogResp?.catalog) {
        setCatalog(catalogResp.catalog);
      }
      if (sessionResp?.authenticated && sessionResp.owner) {
        setOwner(sessionResp.owner);
        setActiveModality(sessionResp.owner.preferredModality);
        setIntermediariaBusiness(sessionResp.intermediariaBusiness ?? null);
      }
      setShowIntroCurtain(false);
    });

    return () => {
      mounted = false;
    };
  }, []);

  const handleSwitchDashboardModality = async (modality: SerestaModality) => {
    setActiveModality(modality);
    setGuideOverride(null);
    if (!owner) return;
    try {
      const { owner: updated } = await portalApi.switchModality(modality);
      setOwner(updated);
    } catch {
      // Conservar cambio visual local aunque falle la preferencia remota
    }
  };

  const handleLogout = async () => {
    await portalApi.logout().catch(() => undefined);
    setOwner(null);
    setIntermediariaBusiness(null);
    setRoute({ kind: 'landing-home' });
  };

  const sceneKey =
    route.kind === 'modality-detail'
      ? `modality-${route.modality}`
      : route.kind === 'auth'
        ? `auth-${route.mode}-${route.modality}`
        : route.kind === 'dashboard'
          ? `dashboard-${activeModality}`
          : 'landing-home';

  const selectedPublicModality =
    route.kind === 'modality-detail'
      ? route.modality
      : route.kind === 'auth'
        ? route.modality
        : null;

  return (
    <SceneStage showIntroCurtain={showIntroCurtain} sceneKey={sceneKey}>
      {route.kind === 'dashboard' && owner ? (
        <DashboardShell
          owner={owner}
          activeModality={activeModality}
          onSwitchModality={handleSwitchDashboardModality}
          onNavigatePublicHome={() => setRoute({ kind: 'landing-home' })}
          onLogout={handleLogout}
          guideOverride={guideOverride}
          onClearGuideOverride={() => setGuideOverride(null)}
        >
          {activeModality === 'intermediaria' && (
            <IntermediariaWorkspace
              profiles={catalog.profiles}
              initialBusiness={intermediariaBusiness}
              onBusinessSaved={setIntermediariaBusiness}
              onNotifyAvatar={setGuideOverride}
            />
          )}
          {activeModality === 'local' && <LocalWorkspace owner={owner} />}
          {activeModality === 'seresta' && (
            <SerestaDedicatedWorkspace owner={owner} />
          )}
        </DashboardShell>
      ) : (
        <>
          <PublicNavbar
            selectedModality={selectedPublicModality}
            owner={owner}
            onGoHome={() => setRoute({ kind: 'landing-home' })}
            onSelectModality={(modality) =>
              setRoute({ kind: 'modality-detail', modality })
            }
            onGoAuth={(mode, modality = 'intermediaria') =>
              setRoute({ kind: 'auth', mode, modality })
            }
            onGoDashboard={() => setRoute({ kind: 'dashboard' })}
          />

          {route.kind === 'landing-home' && (
            <LandingHomeView
              modalities={catalog.modalities}
              onExploreModality={(modality) =>
                setRoute({ kind: 'modality-detail', modality })
              }
              onStartAuth={(mode, modality) =>
                setRoute({ kind: 'auth', mode, modality })
              }
            />
          )}

          {route.kind === 'modality-detail' && (
            <ModalityDetailView
              modality={
                catalog.modalities.find((m) => m.id === route.modality) ??
                catalog.modalities[1]
              }
              profiles={catalog.profiles}
              onStartAuth={(mode, modality) =>
                setRoute({ kind: 'auth', mode, modality })
              }
              onBackHome={() => setRoute({ kind: 'landing-home' })}
            />
          )}

          {route.kind === 'auth' && (
            <AuthGlobalView
              initialMode={route.mode}
              initialModality={route.modality}
              onAuthenticated={async (authedOwner, chosenModality) => {
                setOwner(authedOwner);
                setActiveModality(chosenModality);
                const bizResp = await portalApi
                  .getIntermediariaBusiness()
                  .catch(() => ({ businessView: null }));
                setIntermediariaBusiness(bizResp.businessView);
                setRoute({ kind: 'dashboard' });
              }}
              onBackHome={() => setRoute({ kind: 'landing-home' })}
            />
          )}
        </>
      )}
    </SceneStage>
  );
}
