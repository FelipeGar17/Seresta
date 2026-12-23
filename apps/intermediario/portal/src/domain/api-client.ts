import type {
  OwnerProfile,
  PortalBusinessView,
  PublicCatalogPayload,
  SerestaModality,
} from './types';

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly field?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

  const payload = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;

  if (!response.ok) {
    const message =
      typeof payload.error === 'string'
        ? payload.error
        : `Error HTTP ${response.status}`;
    const code = typeof payload.code === 'string' ? payload.code : undefined;
    const field = typeof payload.field === 'string' ? payload.field : undefined;
    throw new ApiClientError(message, response.status, code, field);
  }

  return payload as T;
}

export const portalApi = {
  getCatalog(): Promise<{ catalog: PublicCatalogPayload }> {
    return requestJson('/api/catalog/profiles', { method: 'GET' });
  },

  getSession(): Promise<{
    authenticated: boolean;
    owner: OwnerProfile | null;
    intermediariaBusiness?: PortalBusinessView | null;
  }> {
    return requestJson('/api/auth/session', { method: 'GET' });
  },

  register(input: {
    email: string;
    password: string;
    displayName: string;
    phoneE164?: string;
    preferredModality: SerestaModality;
  }): Promise<{ owner: OwnerProfile }> {
    return requestJson('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  login(input: {
    email: string;
    password: string;
  }): Promise<{ owner: OwnerProfile }> {
    return requestJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  logout(): Promise<{ loggedOut: boolean }> {
    return requestJson('/api/auth/logout', { method: 'POST', body: '{}' });
  },

  switchModality(modality: SerestaModality): Promise<{ owner: OwnerProfile }> {
    return requestJson('/api/account/modality', {
      method: 'PUT',
      body: JSON.stringify({ modality }),
    });
  },

  getIntermediariaBusiness(): Promise<{
    businessView: PortalBusinessView | null;
  }> {
    return requestJson('/api/intermediaria/business', { method: 'GET' });
  },

  saveIntermediariaBusiness(payload: {
    city: string;
    active: boolean;
    routingCode?: string;
    config: Record<string, unknown>;
  }): Promise<{ businessView: PortalBusinessView }> {
    return requestJson('/api/intermediaria/business', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  setStaffStatus(
    staffId: string,
    active: boolean,
  ): Promise<{ businessView: PortalBusinessView }> {
    return requestJson(
      `/api/intermediaria/staff/${encodeURIComponent(staffId)}/status`,
      {
        method: 'POST',
        body: JSON.stringify({ active }),
      },
    );
  },

  deleteStaffPermanently(
    staffId: string,
    options: {
      confirmIrreversibleRemoval: boolean;
      deleteGoogleCalendarPermanently: boolean;
    },
  ): Promise<{
    businessView: PortalBusinessView;
    calendarDecision: 'preserve-calendar' | 'marked-for-google-deletion';
  }> {
    return requestJson(
      `/api/intermediaria/staff/${encodeURIComponent(staffId)}`,
      {
        method: 'DELETE',
        body: JSON.stringify(options),
      },
    );
  },
};
