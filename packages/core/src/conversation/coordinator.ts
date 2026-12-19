import { randomUUID } from 'node:crypto';
import type {
  ConfiguracionNegocio,
  Conversation,
  Identifier,
} from '../types.js';
import { analyzeReservationMessage } from '../booking/reservation-intake.js';
import {
  getActiveBarbers,
  getAvailableBarbers,
  getBusinessWithBarberServices,
  getServicesForBarber,
} from '../booking/barber-policy.js';
import { getStaffLabel } from '../config/business-profiles.js';
import { detectIntentDetailed } from '../nlp/intent-detector.js';
import {
  getBookingResumePrompt,
  handleBookingFlow,
  isActiveBookingState,
} from './booking-flow.js';
import {
  findMentionedBarbers,
  isBarberChangeRequest,
} from './barber-selection.js';
import {
  getAvailabilityInquiryResumePrompt,
  handleAvailabilityInquiry,
} from './availability-inquiry-flow.js';
import { buildCatalogReply, isCatalogIntent } from './catalog-reply.js';
import {
  continueCancellationFlow,
  startCancellationFlow,
} from './cancellation-flow.js';
import { handleCourtesyFlow, isCourtesyTurn } from './courtesy-flow.js';
import {
  getCatalogFollowUpReply,
  getEntryOptionsReply,
  getEntryMenuSelectionIntent,
  getInitialWelcomeReply,
  getIntentClarificationReply,
  getUnrecognizedEntryReply,
} from './entry-replies.js';
import { mergeReservationData } from './reservation-progress.js';
import {
  handlePostConfirmationAcknowledgment,
  isPostConfirmationAcknowledgment,
} from './post-confirmation-flow.js';
import { MemoryReservationRepository } from '../reservations/memory-reservation-repository.js';
import { MemoryReservationCalendar } from '../reservations/memory-reservation-calendar.js';
import type { ReservationRepository } from '../reservations/reservation-repository.js';
import type { ReservationCalendar } from '../reservations/reservation-calendar.js';
import type { ReservationProgressField } from './reservation-progress.js';
import type { ConversationStore } from './store.js';
import {
  appendTurnMessages,
  getLastBotQuestion,
  getShortReplyContext,
} from './turn-utils.js';
import {
  clearOfferedOptions,
  resolveOfferedOption,
  setOfferedOptions,
} from './offered-options.js';
import {
  getBarberSelectionReply,
  getSelectableServices,
} from './booking-replies.js';

export const CONVERSATION_TTL_MINUTES = 10;

export interface ConversationCoordinatorOptions {
  now?: () => Date;
  idFactory?: () => string;
  reservations?: ReservationRepository;
  calendar?: ReservationCalendar;
}

export interface IncomingConversationMessage {
  business: ConfiguracionNegocio;
  contactId: Identifier;
  whatsappId: string;
  customerPhone?: string;
  messageId?: Identifier;
  receivedAt?: Date;
  message: string;
}

export interface ConversationTurnResult {
  conversation: Conversation;
  reply: string;
  nextField: ReservationProgressField | null;
}

// Coordinador: carga la conversación, analiza el mensaje una vez, decide qué
// flujo responde y persiste. Las reglas de cada flujo viven en su módulo
// (`booking-flow.ts`, `catalog-reply.ts`, `courtesy-flow.ts`).
export class ConversationCoordinator {
  private readonly now: () => Date;
  private readonly idFactory: () => string;
  private readonly reservations: ReservationRepository;
  private readonly calendar: ReservationCalendar;

  constructor(
    private readonly store: ConversationStore,
    options: ConversationCoordinatorOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.idFactory = options.idFactory ?? (() => randomUUID());
    this.reservations =
      options.reservations ?? new MemoryReservationRepository();
    this.calendar = options.calendar ?? new MemoryReservationCalendar();
  }

  async handleMessage(
    input: IncomingConversationMessage,
  ): Promise<ConversationTurnResult> {
    const now = input.receivedAt ?? this.now();
    // La conversación vence a los 10 minutos sin mensajes; cada mensaje renueva
    // el plazo. El almacén la ignora cuando `expiresAt <= now`.
    const renewedExpiration = new Date(
      now.getTime() + CONVERSATION_TTL_MINUTES * 60 * 1000,
    );
    let existing = await this.store.getByContact(
      input.business.businessId,
      input.contactId,
      now,
    );
    if (input.messageId && existing) {
      const duplicateIndex = existing.messages.findIndex(
        (message) => message.externalMessageId === input.messageId,
      );
      if (duplicateIndex >= 0) {
        const previousReply = existing.messages
          .slice(duplicateIndex + 1)
          .find((message) => message.direction === 'outgoing');
        if (!previousReply) {
          throw new Error(
            `El mensaje externo "${input.messageId}" ya fue procesado sin una respuesta persistida.`,
          );
        }
        return {
          conversation: existing,
          reply: previousReply.text,
          nextField: null,
        };
      }
    }
    const mentionedBarbers = findMentionedBarbers(
      input.message,
      input.business,
    );
    const mentionedBarber =
      mentionedBarbers.length === 1
        ? getAvailableBarbers(input.business).find(
            (barber) => barber.id === mentionedBarbers[0]?.id,
          )
        : undefined;
    const existingBarberId = existing?.data.barberId;
    const existingIntakeBarber = existingBarberId
      ? getAvailableBarbers(input.business).find(
          (barber) => barber.id === existingBarberId,
        )
      : undefined;
    const intakeBarberId =
      mentionedBarber?.id ?? existingIntakeBarber?.id;
    const intakeServices = intakeBarberId
      ? getServicesForBarber(input.business, intakeBarberId)
      : undefined;
    const intakeOptions = {
      now,
      ...(intakeServices
        ? { serviceIds: intakeServices.map((service) => service.id) }
        : {}),
    };
    const shortReplyContext = existing
      ? getShortReplyContext(existing)
      : undefined;
    let intake = analyzeReservationMessage(input.message, input.business, {
      ...intakeOptions,
      shortReplyContext,
    });

    if (
      existing?.state === 'awaiting-acknowledgment' &&
      !isPostConfirmationAcknowledgment(
        intake.analysis.detection.decision.effectiveIntent,
        intake.analysis.detection.normalized,
      )
    ) {
      existing.state = 'completed';
      existing.updatedAt = now;
      await this.store.update(existing);
      existing = null;
      const newMentionedBarbers = findMentionedBarbers(
        input.message,
        input.business,
      );
      const newBarber =
        newMentionedBarbers.length === 1
          ? getAvailableBarbers(input.business).find(
              (barber) => barber.id === newMentionedBarbers[0]?.id,
            )
          : undefined;
      intake = analyzeReservationMessage(input.message, input.business, {
        now,
        ...(newBarber
          ? {
              serviceIds: getServicesForBarber(
                input.business,
                newBarber.id,
              ).map((service) => service.id),
            }
          : {}),
      });
    }

    const menuSelectionIntent =
      existing?.state === 'idle'
        ? getEntryMenuSelectionIntent(
            intake.analysis.detection.normalized,
            getLastBotQuestion(existing),
          )
        : undefined;
    const effectiveIntent =
      menuSelectionIntent ??
      intake.analysis.detection.decision.effectiveIntent;

    const conversation: Conversation = existing
      ? {
          ...existing,
          messages: [...existing.messages],
          data: { ...existing.data },
          cancellation: existing.cancellation && {
            ...existing.cancellation,
            reservationIds: [...existing.cancellation.reservationIds],
          },
          updatedAt: now,
          expiresAt:
            existing.state === 'awaiting-acknowledgment'
              ? existing.expiresAt
              : renewedExpiration,
        }
      : {
          id: this.idFactory(),
          businessId: input.business.businessId,
          contactId: input.contactId,
          whatsappId: input.whatsappId,
          customerPhone: input.customerPhone,
          intent: effectiveIntent,
          state: 'idle',
          messages: [],
          data: {},
          expiresAt: renewedExpiration,
          createdAt: now,
          updatedAt: now,
        };

    if (
      !menuSelectionIntent &&
      intake.analysis.detection.decision.action === 'clarify'
    ) {
      const clarification = getIntentClarificationReply(
        intake.analysis.detection.decision.candidates,
      );
      const reply =
        existing === null
          ? `¡Hola! 👋 Bienvenido a ${input.business.name}.\n\n${clarification}`
          : clarification;
      conversation.intent = 'unknown';
      appendTurnMessages(conversation, input.message, reply, now);
      await this.persistConversation(
        conversation,
        existing !== null,
        input.messageId,
      );

      return { conversation, reply, nextField: null };
    }

    const activeAvailabilityInquiry =
      existing?.state === 'checking-availability' ||
      (existing?.state === 'collecting-barber' &&
        existing.intent === 'check-availability');
    const activeBooking =
      existing !== null &&
      isActiveBookingState(existing.state) &&
      !activeAvailabilityInquiry;
    const startsBooking = effectiveIntent === 'book-appointment';
    const hasAvailabilityDetails = Boolean(
      intake.data.serviceId ||
        intake.data.requestedDate ||
        intake.data.requestedTime ||
        intake.data.ambiguousTime ||
        intake.data.requestedTimeOfDay,
    );
    const startsAvailabilityInquiry =
      !activeBooking && effectiveIntent === 'check-availability';
    const continuesAvailabilityInquiry =
      activeAvailabilityInquiry &&
      effectiveIntent !== 'book-appointment' &&
      effectiveIntent !== 'cancel-appointment' &&
      effectiveIntent !== 'reschedule-appointment' &&
      effectiveIntent !== 'check-prices' &&
      (effectiveIntent === 'check-availability' ||
        effectiveIntent === 'unknown' ||
        hasAvailabilityDetails);
    const previousIncoming = [...conversation.messages]
      .reverse()
      .find((message) => message.direction === 'incoming');
    const isPriceFollowUp =
      previousIncoming !== undefined &&
      intake.analysis.detection.intent === 'unknown' &&
      intake.data.serviceId !== undefined &&
      /^y\b/u.test(intake.analysis.detection.normalized) &&
      detectIntentDetailed(previousIncoming.text, {
        services: intakeBarberId
          ? getServicesForBarber(input.business, intakeBarberId).map(
              ({ id, name, aliases }) => ({ id, name, aliases }),
            )
          : input.business.services.map(({ id, name, aliases }) => ({
              id,
              name,
              aliases,
            })),
      }).intent === 'check-prices';
    const catalogIntent = isPriceFollowUp
      ? 'check-prices'
      : effectiveIntent;

    // Cancelación de una cita confirmada: si ya hay una en curso recibe todos
    // los mensajes; si no, la inicia el cliente fuera de una reserva.
    const activeCancellation = existing?.state === 'awaiting-cancellation';
    if (
      activeCancellation ||
      (!activeBooking && catalogIntent === 'cancel-appointment')
    ) {
      const cancellationInput = {
        conversation,
        business: input.business,
        reservations: this.reservations,
        calendar: this.calendar,
        message: input.message,
        now,
      };
      if (activeAvailabilityInquiry) {
        conversation.data = {};
        conversation.state = 'idle';
      }
      const { reply, nextField } = activeCancellation
        ? await continueCancellationFlow({
            ...cancellationInput,
            normalized: intake.analysis.detection.normalized,
          })
        : await startCancellationFlow(cancellationInput);
      await this.persistConversation(
        conversation,
        existing !== null,
        input.messageId,
      );

      return { conversation, reply, nextField };
    }

    let barberSelectedInTurn = false;
    const schedulingFlow =
      (activeBooking ||
        startsBooking ||
        startsAvailabilityInquiry ||
        continuesAvailabilityInquiry) &&
      !isCatalogIntent(catalogIntent);
    if (schedulingFlow) {
      const activeBarbers = getActiveBarbers(input.business);
      const availableBarbers = getAvailableBarbers(input.business);
      const mentioned = findMentionedBarbers(input.message, input.business);
      const normalized = intake.analysis.detection.normalized;
      const changingBarber =
        isBarberChangeRequest(normalized, input.business) ||
        (mentioned.length > 0 &&
          (mentioned.length !== 1 ||
            mentioned[0]?.id !== conversation.data.barberId));

      const offeredBarber = resolveOfferedOption(
        conversation,
        normalized,
        'barber',
      );
      const requestedBarberId =
        offeredBarber ??
        (mentioned.length === 1 ? mentioned[0]?.id : undefined);
      const requestedBarber = requestedBarberId
        ? availableBarbers.find(
            (barber) => barber.id === requestedBarberId,
          )
        : undefined;
      const currentBarber = conversation.data.barberId
        ? availableBarbers.find(
            (barber) => barber.id === conversation.data.barberId,
          )
        : undefined;
      const needsSelection =
        existing?.state === 'collecting-barber' ||
        changingBarber ||
        (!currentBarber &&
          !(activeBarbers.length === 1 && availableBarbers.length === 1));
      const selectedBarber =
        requestedBarber ??
        (!needsSelection && currentBarber
          ? currentBarber
          : !needsSelection &&
              activeBarbers.length === 1 &&
              availableBarbers.length === 1
            ? availableBarbers[0]
            : undefined);
      const inquiry =
        startsAvailabilityInquiry || continuesAvailabilityInquiry;
      const conversationIntent = inquiry
        ? 'check-availability'
        : 'book-appointment';

      conversation.intent = conversationIntent;

      if (!selectedBarber) {
        conversation.data = mergeReservationData(
          conversation.data,
          intake.data,
        );
        if (changingBarber || !currentBarber) {
          delete conversation.data.barberId;
          delete conversation.data.startsAt;
          delete conversation.data.endsAt;
          delete conversation.data.occupiedEndsAt;
        }

        if (availableBarbers.length === 0) {
          const reply = getBarberSelectionReply(input.business);
          conversation.state = 'completed';
          clearOfferedOptions(conversation);
          appendTurnMessages(conversation, input.message, reply, now);
          await this.persistConversation(
            conversation,
            existing !== null,
            input.messageId,
          );
          return { conversation, reply, nextField: null };
        }

        const reply = [
          mentioned.length > 0
            ? `Ese ${getStaffLabel(input.business).singular} no está disponible para nuevas citas.`
            : undefined,
          getBarberSelectionReply(input.business),
        ]
          .filter((line): line is string => line !== undefined)
          .join('\n\n');
        conversation.state = 'collecting-barber';
        setOfferedOptions(
          conversation,
          'barber',
          availableBarbers.map((barber) => barber.id),
        );
        appendTurnMessages(conversation, input.message, reply, now);
        await this.persistConversation(
          conversation,
          existing !== null,
          input.messageId,
        );
        return { conversation, reply, nextField: 'barberId' };
      }

      const previousBarberId = conversation.data.barberId;
      conversation.data.barberId = selectedBarber.id;
      barberSelectedInTurn =
        previousBarberId !== selectedBarber.id ||
        existing?.state === 'collecting-barber' ||
        offeredBarber !== undefined;
      if (previousBarberId !== selectedBarber.id) {
        delete conversation.data.startsAt;
        delete conversation.data.endsAt;
        delete conversation.data.occupiedEndsAt;
        clearOfferedOptions(conversation);
        const allowedServices = getServicesForBarber(
          input.business,
          selectedBarber.id,
        );
        if (
          conversation.data.serviceId &&
          !allowedServices.some(
            (service) => service.id === conversation.data.serviceId,
          )
        ) {
          delete conversation.data.serviceId;
        }
        if (activeBooking) conversation.state = 'collecting-service';
      }

      if (inquiry) {
        conversation.state = 'checking-availability';
      } else if (conversation.state === 'collecting-barber') {
        conversation.state = 'collecting-service';
      }
    }

    if (startsAvailabilityInquiry || continuesAvailabilityInquiry) {
      const { reply, nextField } = await handleAvailabilityInquiry({
        conversation,
        intake,
        business: input.business,
        reservations: this.reservations,
        calendar: this.calendar,
        message: input.message,
        now,
      });
      await this.persistConversation(
        conversation,
        existing !== null,
        input.messageId,
      );

      return { conversation, reply, nextField };
    }

    if (existing?.state === 'awaiting-acknowledgment') {
      const { reply, nextField } = handlePostConfirmationAcknowledgment(
        conversation,
        catalogIntent,
        input.message,
        now,
      );
      await this.persistConversation(conversation, true, input.messageId);

      return { conversation, reply, nextField };
    }

    // Las consultas de catálogo conservan el borrador, salvo que nombren
    // explícitamente otro profesional durante una reserva activa.
    if (isCatalogIntent(catalogIntent)) {
      if (
        activeBooking &&
        mentionedBarber &&
        conversation.data.barberId !== mentionedBarber.id
      ) {
        conversation.data.barberId = mentionedBarber.id;
        delete conversation.data.startsAt;
        delete conversation.data.endsAt;
        delete conversation.data.occupiedEndsAt;
        clearOfferedOptions(conversation);
        if (
          conversation.data.serviceId &&
          !getServicesForBarber(input.business, mentionedBarber.id).some(
            (service) => service.id === conversation.data.serviceId,
          )
        ) {
          delete conversation.data.serviceId;
        }
        conversation.state = 'collecting-service';
      }

      const catalogBusiness = intakeBarberId
        ? getBusinessWithBarberServices(input.business, intakeBarberId)
        : input.business;
      const catalogReply = buildCatalogReply(
        catalogBusiness,
        catalogIntent,
        intake.analysis,
      );
      let nextField: ReservationProgressField | null = null;
      let followUp = getCatalogFollowUpReply();

      if (activeBooking) {
        const resume = getBookingResumePrompt(conversation, input.business);
        nextField = resume.nextField;
        followUp = resume.followUp;
        if (nextField === 'serviceId') {
          setOfferedOptions(
            conversation,
            'service',
            getSelectableServices(input.business, conversation.data.barberId).map(
              (service) => service.id,
            ),
          );
        }
      } else if (activeAvailabilityInquiry) {
        const resume = getAvailabilityInquiryResumePrompt(
          conversation.data,
          input.business,
        );
        nextField = resume.nextField;
        followUp = resume.reply;
        conversation.intent = 'check-availability';
      } else {
        conversation.intent = catalogIntent;
      }

      const reply = `${catalogReply}\n\n${followUp}`;
      appendTurnMessages(conversation, input.message, reply, now);
      await this.persistConversation(
        conversation,
        existing !== null,
        input.messageId,
      );

      return { conversation, reply, nextField };
    }

    if (isCourtesyTurn(catalogIntent, activeBooking)) {
      const { reply, nextField } = handleCourtesyFlow({
        conversation,
        intent: catalogIntent,
        business: input.business,
        message: input.message,
        now,
      });
      if (activeAvailabilityInquiry) {
        conversation.data = {};
        conversation.state = 'completed';
      }
      await this.persistConversation(
        conversation,
        existing !== null,
        input.messageId,
      );

      return { conversation, reply, nextField };
    }

    if (!activeBooking && !startsBooking) {
      const reply =
        catalogIntent === 'unknown'
          ? existing === null
            ? getInitialWelcomeReply(input.business.name)
            : getUnrecognizedEntryReply()
          : getEntryOptionsReply();
      conversation.intent =
        effectiveIntent;
      appendTurnMessages(conversation, input.message, reply, now);
      await this.persistConversation(
        conversation,
        existing !== null,
        input.messageId,
      );

      return { conversation, reply, nextField: null };
    }

    const { reply, nextField } = await handleBookingFlow({
      conversation,
      intake,
      intentOverride: menuSelectionIntent,
      barberSelectedInTurn,
      business: input.business,
      reservations: this.reservations,
      calendar: this.calendar,
      message: input.message,
      now,
    });
    await this.persistConversation(
      conversation,
      existing !== null,
      input.messageId,
    );

    return { conversation, reply, nextField };
  }

  private async persistConversation(
    conversation: Conversation,
    exists: boolean,
    messageId?: Identifier,
  ): Promise<void> {
    if (messageId) {
      const incoming = [...conversation.messages]
        .reverse()
        .find((message) => message.direction === 'incoming');
      if (!incoming) {
        throw new Error(
          `No se encontró el turno entrante para el mensaje "${messageId}".`,
        );
      }
      incoming.externalMessageId = messageId;
    }

    if (exists) {
      await this.store.update(conversation);
    } else {
      await this.store.save(conversation);
    }
  }
}
