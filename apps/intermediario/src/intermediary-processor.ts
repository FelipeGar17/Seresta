import type { ConversationTurnResult } from '../../../packages/core/src/conversation/coordinator.js';
import type { IncomingConversationHandler } from '../../../packages/core/src/messaging/incoming-message-processor.js';
import type { RememberedBusiness } from './business-resolver.js';
import {
  extractRoutingCode,
  normalizeBusinessText,
  resolveBusiness,
  stripRoutingCode,
  type BusinessDirectoryEntry,
  type BusinessResolution,
} from './business-resolver.js';
import type { BusinessDirectoryPort } from './business-directory-store.js';
import {
  type BusinessSelectionState,
  type BusinessSelectionStorePort,
} from './business-selection-store.js';
import { toIncomingConversationMessage } from './webhook-events.js';
import type { NormalizedTextMessage } from './webhook-events.js';

export interface LastBusinessMemoryPort {
  get(customerKey: string, now: Date): Promise<RememberedBusiness | undefined>;
  saveConfirmed(
    customerKey: string,
    businessId: string,
    confirmedAt: Date,
  ): Promise<void>;
}

export type IntermediaryMessageOutcome =
  | {
      kind: 'selection-required';
      text: string;
      resolution: Exclude<BusinessResolution, { kind: 'resolved' }>;
    }
  | {
      kind: 'conversation';
      businessId: string;
      turn: ConversationTurnResult;
      lastBusinessMemory:
        | { status: 'not-updated' }
        | { status: 'saved' }
        | { status: 'failed'; error: string };
    };

const isAffirmative = (message: string): boolean =>
  new Set(['si', 'si confirmo', 'confirmo', 'correcto', 'de acuerdo']).has(
    normalizeBusinessText(message),
  );

const isNegative = (message: string): boolean =>
  new Set(['no', 'no confirmo', 'no gracias']).has(
    normalizeBusinessText(message),
  );

const isSelectionCancellation = (message: string): boolean =>
  new Set(['cancelar', 'salir', 'cambiar local']).has(
    normalizeBusinessText(message),
  );

const getAvailableCities = (
  candidates: BusinessDirectoryEntry[],
): string[] =>
  [...new Set(candidates.map((candidate) => candidate.city))].sort((a, b) =>
    a.localeCompare(b, 'es'),
  );

const citiesReply = (candidates: BusinessDirectoryEntry[]): string =>
  getAvailableCities(candidates).length === 1
    ? `Encontré varios locales con ese nombre en ${candidates[0]?.city ?? 'esa ciudad'}. Para no elegir uno incorrecto, abre el enlace específico del local.`
    : `Encontré varios locales con ese nombre. Indícame en qué ciudad está el que buscas: ${getAvailableCities(candidates).join(', ')}.`;

const confirmReply = (business: BusinessDirectoryEntry): string =>
  `¿Quieres continuar con ${business.business.name}, en ${business.city}? Responde “sí” o “no”.`;

const noLocalReply =
  'Para ayudarte, indica el nombre del local o inicia desde el enlace de ese local.';

const ROUTING_MESSAGE_WORDS = new Set([
  'agendar',
  'agenda',
  'buenas',
  'buenos',
  'cita',
  'citas',
  'con',
  'consultar',
  'de',
  'el',
  'en',
  'favor',
  'hola',
  'la',
  'las',
  'los',
  'necesito',
  'para',
  'por',
  'precios',
  'quiero',
  'quisiera',
  'reservar',
  'reserva',
  'servicios',
  'una',
  'un',
  'ver',
]);

const isGenericRoutingMessage = (message: string): boolean => {
  const words = normalizeBusinessText(stripRoutingCode(message))
    .split(' ')
    .filter(Boolean);
  return words.every(
    (word) => ROUTING_MESSAGE_WORDS.has(word) || /^\d+$/u.test(word),
  );
};

export class IntermediaryMessageProcessor {
  constructor(
    private readonly directory: BusinessDirectoryPort,
    private readonly coordinator: IncomingConversationHandler,
    private readonly lastBusinessMemory: LastBusinessMemoryPort,
    private readonly selections: BusinessSelectionStorePort,
  ) {}

  async handle(
    message: NormalizedTextMessage,
    customerKey: string,
  ): Promise<IntermediaryMessageOutcome> {
    const now = message.receivedAt;
    const routingCode = extractRoutingCode(message.body);
    const businesses =
      routingCode.kind === 'invalid'
        ? []
        : routingCode.kind === 'one' &&
            isGenericRoutingMessage(message.body)
          ? await this.getBusinessByRoutingCode(routingCode.code)
          : await this.directory.listActive();
    const resolution = resolveBusiness({
      message: message.body,
      businesses,
      now,
    });

    if (resolution.kind === 'resolved') {
      return this.routeToBusiness(message, customerKey, resolution.business, businesses);
    }

    if (resolution.kind !== 'not-found') {
      return this.promptForResolution(
        resolution,
        customerKey,
        now,
        businesses,
      );
    }

    const selection = await this.selections.get(customerKey, now);
    if (selection) {
      const selectedOutcome = await this.handleSelectionReply(
        message,
        customerKey,
        selection.state,
        businesses,
      );
      if (selectedOutcome) return selectedOutcome;
    }

    const rememberedBusiness = await this.lastBusinessMemory.get(
      customerKey,
      now,
    );
    if (rememberedBusiness) {
      const rememberedResolution = resolveBusiness({
        message: message.body,
        businesses,
        rememberedBusiness,
        now,
      });
      if (rememberedResolution.kind === 'resolved') {
        return this.routeToBusiness(
          message,
          customerKey,
          rememberedResolution.business,
          businesses,
        );
      }
      if (rememberedResolution.kind !== 'not-found') {
        return this.promptForResolution(
          rememberedResolution,
          customerKey,
          now,
          businesses,
        );
      }
    }

    return {
      kind: 'selection-required',
      text: noLocalReply,
      resolution: { kind: 'not-found' },
    };
  }

  private async getBusinessByRoutingCode(
    routingCode: string,
  ): Promise<BusinessDirectoryEntry[]> {
    const business = await this.directory.findActiveByRoutingCode(routingCode);
    return business ? [business] : [];
  }

  private async handleSelectionReply(
    message: NormalizedTextMessage,
    customerKey: string,
    state: BusinessSelectionState,
    businesses: BusinessDirectoryEntry[],
  ): Promise<IntermediaryMessageOutcome | undefined> {
    if (state.kind === 'active') {
      const selectedBusiness = businesses.find(
        (entry) => entry.business.businessId === state.businessId,
      );
      if (!selectedBusiness) {
        await this.selections.delete(customerKey);
        return undefined;
      }
      return this.routeToBusiness(
        message,
        customerKey,
        selectedBusiness.business,
        businesses,
      );
    }

    if (isSelectionCancellation(message.body)) {
      await this.selections.delete(customerKey);
      return {
        kind: 'selection-required',
        text: noLocalReply,
        resolution: { kind: 'not-found' },
      };
    }

    if (state.kind === 'confirm') {
      const selectedBusiness = businesses.find(
        (entry) => entry.business.businessId === state.businessId,
      );
      if (!selectedBusiness) {
        await this.selections.delete(customerKey);
        return {
          kind: 'selection-required',
          text: noLocalReply,
          resolution: { kind: 'not-found' },
        };
      }
      if (isNegative(message.body)) {
        await this.selections.delete(customerKey);
        return {
          kind: 'selection-required',
          text: noLocalReply,
          resolution: { kind: 'not-found' },
        };
      }
      if (isAffirmative(message.body)) {
        await this.selections.save(
          customerKey,
          { kind: 'active', businessId: state.businessId },
          message.receivedAt,
        );
        return {
          kind: 'selection-required',
          text: `Local confirmado. ¿Qué necesitas hacer en ${selectedBusiness.business.name}?`,
          resolution: {
            kind: 'confirmation-required',
            business: selectedBusiness.business,
            source: 'remembered',
          },
        };
      }
      return {
        kind: 'selection-required',
        text: confirmReply(selectedBusiness),
        resolution: {
          kind: 'confirmation-required',
          business: selectedBusiness.business,
          source: 'remembered',
        },
      };
    }

    const normalizedMessage = normalizeBusinessText(message.body);
    const candidates = state.businessIds
      .map((businessId) =>
        businesses.find((entry) => entry.business.businessId === businessId),
      )
      .filter((entry): entry is BusinessDirectoryEntry => entry !== undefined);
    const cityMatches = candidates.filter((candidate) =>
      normalizedMessage.includes(normalizeBusinessText(candidate.city)),
    );

    if (cityMatches.length === 1) {
      const selectedBusiness = cityMatches[0];
      if (!selectedBusiness) return undefined;
      await this.selections.save(
        customerKey,
        { kind: 'confirm', businessId: selectedBusiness.business.businessId },
        message.receivedAt,
      );
      return {
        kind: 'selection-required',
        text: confirmReply(selectedBusiness),
        resolution: {
          kind: 'confirmation-required',
          business: selectedBusiness.business,
          source: 'city-disambiguation',
        },
      };
    }

    if (
      cityMatches.length > 1 &&
      getAvailableCities(cityMatches).length === 1
    ) {
      await this.selections.delete(customerKey);
      return {
        kind: 'selection-required',
        text: citiesReply(cityMatches),
        resolution: { kind: 'choose-business', candidates: cityMatches },
      };
    }

    return {
      kind: 'selection-required',
      text:
        candidates.length > 0
          ? citiesReply(candidates)
          : noLocalReply,
      resolution:
        candidates.length > 0
          ? { kind: 'choose-business', candidates }
          : { kind: 'not-found' },
    };
  }

  private async promptForResolution(
    resolution: Exclude<BusinessResolution, { kind: 'resolved' }>,
    customerKey: string,
    now: Date,
    businesses: BusinessDirectoryEntry[],
  ): Promise<IntermediaryMessageOutcome> {
    let text: string;
    let state: BusinessSelectionState | undefined;

    switch (resolution.kind) {
      case 'confirmation-required': {
        const entry = businesses.find(
          (candidate) =>
            candidate.business.businessId === resolution.business.businessId,
        );
        if (!entry) {
          text = noLocalReply;
          break;
        }
        text = confirmReply(entry);
        state = { kind: 'confirm', businessId: entry.business.businessId };
        break;
      }
      case 'choose-business':
        text = citiesReply(resolution.candidates);
        state = {
          kind: 'choose-city',
          businessIds: resolution.candidates.map(
            (candidate) => candidate.business.businessId,
          ),
        };
        break;
      case 'conflicting-selection':
        text =
          'El enlace y el nombre indican locales distintos. Abre el enlace correcto o escribe el nombre del local que buscas.';
        break;
      case 'invalid-routing-code':
        text =
          'No pude reconocer el enlace del local. Abre el enlace correcto o escribe el nombre del local.';
        break;
      case 'not-found':
        text = noLocalReply;
        break;
    }

    if (state) {
      await this.selections.save(customerKey, state, now);
    } else {
      await this.selections.delete(customerKey);
    }
    return { kind: 'selection-required', text, resolution };
  }

  private async routeToBusiness(
    message: NormalizedTextMessage,
    customerKey: string,
    business: BusinessDirectoryEntry['business'],
    businesses: BusinessDirectoryEntry[],
  ): Promise<IntermediaryMessageOutcome> {
    const selectedEntry = businesses.find(
      (entry) => entry.business.businessId === business.businessId,
    );
    if (!selectedEntry) {
      throw new Error(
        `Resolved business "${business.businessId}" is missing from the active directory`,
      );
    }
    await this.selections.save(
      customerKey,
      { kind: 'active', businessId: business.businessId },
      message.receivedAt,
    );
    const turn = await this.coordinator.handleMessage(
      toIncomingConversationMessage(message, business),
    );
    if (turn.conversation.state !== 'awaiting-acknowledgment') {
      return {
        kind: 'conversation',
        businessId: business.businessId,
        turn,
        lastBusinessMemory: { status: 'not-updated' },
      };
    }

    try {
      await this.lastBusinessMemory.saveConfirmed(
        customerKey,
        business.businessId,
        turn.conversation.updatedAt,
      );
      return {
        kind: 'conversation',
        businessId: business.businessId,
        turn,
        lastBusinessMemory: { status: 'saved' },
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error(
        `No se pudo actualizar la memoria del último local: ${detail}`,
      );
      return {
        kind: 'conversation',
        businessId: business.businessId,
        turn,
        lastBusinessMemory: { status: 'failed', error: detail },
      };
    }
  }
}
