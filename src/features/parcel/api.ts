import { AuthApiError } from '../auth/api';
import { cleanContact } from '../delivery/contact';
import { validateRequest, type DeliveryRequest } from '../delivery/model';
import { isCoordinate } from '../maps/places';
import { suggestedVehicle } from '../negotiation/selection';

export type ParcelJob = DeliveryRequest & { customerId: string };
export type ParcelOffer = {
  id: string;
  driverId: string;
  by: 'customer' | 'driver';
  amount: number;
  status: 'pending' | 'accepted' | 'countered' | 'declined' | 'expired';
  createdAt: string;
  expiresAt: string | null;
  carriedFrom: string | null;
};
export type ParcelMatching = {
  id: string;
  requestId: string;
  minimumFare: number;
  status: 'open' | 'locked';
  assignment: {
    order: string[];
    basis: 'nearest' | 'cheapest';
    currentDriverId: string | null;
    triedDriverIds: string[];
  };
  messageCounts: { customer: number; driver: number };
  offers: ParcelOffer[];
  lockedFare: number | null;
  lockedOfferId: string | null;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isParcelId = (value: unknown): value is string =>
  typeof value === 'string' && uuid.test(value);
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const date = (v: unknown): v is string =>
  typeof v === 'string' && Number.isFinite(Date.parse(v));
const text = (v: unknown, max = 300): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const money = (v: unknown): v is number =>
  Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 2147483647;

export function parcelErrors(draft: DeliveryRequest) {
  const errors = validateRequest(draft);
  if (
    draft.service !== 'parcel' ||
    draft.parcelDirection !== 'send' ||
    draft.bookingSource ||
    draft.merchantId
  )
    errors.service = 'Choose Send a parcel to continue.';
  if (!isCoordinate(draft.pickupPoint))
    errors.pickup =
      'Choose the pickup on the map or use your current location.';
  if (!isCoordinate(draft.destinationPoint))
    errors.destination = 'Choose the delivery address on the map.';
  if (draft.pickup.length > 300)
    errors.pickup = 'Use an address of at most 300 characters.';
  if (draft.destination.length > 300)
    errors.destination = 'Use an address of at most 300 characters.';
  if (draft.description.length > 2000)
    errors.description = 'Use a description of at most 2,000 characters.';
  if (draft.notes.length > 2000)
    errors.notes = 'Use notes of at most 2,000 characters.';
  return errors;
}

export function parcelPayload(draft: DeliveryRequest) {
  if (Object.keys(parcelErrors(draft)).length)
    throw new Error('Check your parcel details before submitting.');
  return {
    service: 'parcel',
    parcelDirection: 'send',
    size: draft.size,
    vehicle: suggestedVehicle(draft),
    pickup: draft.pickup.trim(),
    destination: draft.destination.trim(),
    pickupPoint: draft.pickupPoint,
    destinationPoint: draft.destinationPoint,
    pickupContact: cleanContact(draft.pickupContact!),
    receiverContact: cleanContact(draft.receiverContact!),
    description: draft.description.trim(),
    notes: draft.notes.trim(),
    method: draft.method,
    urgent: draft.urgent ?? false,
    packaging: draft.packaging ?? false,
    previewConfirmed: true,
    ...(draft.roadRoute
      ? {
          roadRoute: {
            distanceMeters: Math.round(draft.roadRoute.distanceMeters),
            durationSeconds: Math.round(draft.roadRoute.durationSeconds),
          },
        }
      : {}),
  };
}

export function parseParcelJob(value: unknown, customerId: string): ParcelJob {
  const fail = () =>
    new Error('The parcel service returned an unexpected request.');
  if (
    !object(value) ||
    !isParcelId(value.id) ||
    value.customerId !== customerId ||
    value.service !== 'parcel' ||
    value.parcelDirection !== 'send' ||
    !['Small', 'Medium', 'Large'].includes(String(value.size)) ||
    !text(value.pickup) ||
    !text(value.destination) ||
    !date(value.createdAt) ||
    typeof value.previewConfirmed !== 'boolean' ||
    !text(value.pickupContactName, 120) ||
    !text(value.receiverContactName, 120) ||
    typeof value.pickupContactPhone !== 'string' ||
    !/^\+2507[2389]\d{7}$/.test(value.pickupContactPhone) ||
    typeof value.receiverContactPhone !== 'string' ||
    !/^\+2507[2389]\d{7}$/.test(value.receiverContactPhone) ||
    typeof value.urgent !== 'boolean' ||
    typeof value.packaging !== 'boolean' ||
    (value.method !== null &&
      value.method !== 'pickup' &&
      value.method !== 'collection') ||
    (value.description !== null && typeof value.description !== 'string') ||
    (value.notes !== null && typeof value.notes !== 'string') ||
    value.bookingSource !== null
  )
    throw fail();
  const pickupPoint = {
    latitude: value.pickupLatitude,
    longitude: value.pickupLongitude,
  };
  const destinationPoint = {
    latitude: value.destinationLatitude,
    longitude: value.destinationLongitude,
  };
  if (!isCoordinate(pickupPoint) || !isCoordinate(destinationPoint))
    throw fail();
  return {
    id: value.id,
    customerId,
    service: 'parcel',
    parcelDirection: 'send',
    size: value.size as DeliveryRequest['size'],
    pickup: value.pickup,
    destination: value.destination,
    pickupPoint,
    destinationPoint,
    pickupContact: {
      name: value.pickupContactName,
      phone: value.pickupContactPhone,
    },
    receiverContact: {
      name: value.receiverContactName,
      phone: value.receiverContactPhone,
    },
    description: value.description ?? '',
    notes: value.notes ?? '',
    method: value.method ?? 'pickup',
    urgent: value.urgent,
    packaging: value.packaging,
    createdAt: value.createdAt,
    previewConfirmed: value.previewConfirmed,
    quantities: {},
  };
}

export function parseMatching(
  value: unknown,
  requestId: string,
): ParcelMatching {
  const fail = () =>
    new Error('The parcel service returned an unexpected driver search.');
  if (
    !object(value) ||
    !isParcelId(value.id) ||
    value.requestId !== requestId ||
    !money(value.minimumFare) ||
    !['open', 'locked'].includes(String(value.status)) ||
    !object(value.assignment) ||
    !Array.isArray(value.offers)
  )
    throw fail();
  const a = value.assignment;
  if (
    !Array.isArray(a.order) ||
    !a.order.every(isParcelId) ||
    !Array.isArray(a.triedDriverIds) ||
    !a.triedDriverIds.every(isParcelId) ||
    !['nearest', 'cheapest'].includes(String(a.basis)) ||
    (a.currentDriverId !== null && !isParcelId(a.currentDriverId)) ||
    (value.lockedFare !== null && !money(value.lockedFare))
  )
    throw fail();
  if (
    !object(value.messageCounts) ||
    ![value.messageCounts.customer, value.messageCounts.driver].every(
      (count) =>
        Number.isInteger(count) && Number(count) >= 0 && Number(count) <= 3,
    ) ||
    (value.lockedOfferId !== null && !isParcelId(value.lockedOfferId))
  )
    throw fail();
  const offers = value.offers.map(parseParcelOffer);
  if (new Set(offers.map((offer) => offer.id)).size !== offers.length)
    throw fail();
  if (
    value.status === 'locked' &&
    (!money(value.lockedFare) ||
      !isParcelId(value.lockedOfferId) ||
      !offers.some(
        (offer) =>
          offer.id === value.lockedOfferId &&
          offer.status === 'accepted' &&
          offer.amount === value.lockedFare,
      ))
  )
    throw fail();
  if (
    value.status === 'open' &&
    (value.lockedFare !== null || value.lockedOfferId !== null)
  )
    throw fail();

  return {
    id: value.id,
    requestId,
    minimumFare: value.minimumFare,
    status: value.status as 'open' | 'locked',
    assignment: {
      order: a.order,
      basis: a.basis as 'nearest' | 'cheapest',
      currentDriverId: a.currentDriverId as string | null,
      triedDriverIds: a.triedDriverIds,
    },
    lockedFare: value.lockedFare as number | null,
    lockedOfferId: value.lockedOfferId as string | null,
    messageCounts: {
      customer: value.messageCounts.customer as number,
      driver: value.messageCounts.driver as number,
    },
    offers,
  };
}

export function uncertainCreation(error: unknown) {
  return !(
    error instanceof AuthApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408
  );
}

export function parseParcelOffer(offer: unknown): ParcelOffer {
  if (
    !object(offer) ||
    !isParcelId(offer.id) ||
    !isParcelId(offer.driverId) ||
    !['customer', 'driver'].includes(String(offer.by)) ||
    !money(offer.amount) ||
    !['pending', 'accepted', 'countered', 'declined', 'expired'].includes(
      String(offer.status),
    ) ||
    !date(offer.createdAt) ||
    (offer.expiresAt !== null && !date(offer.expiresAt)) ||
    (offer.carriedFrom != null && !isParcelId(offer.carriedFrom))
  )
    throw new Error('The parcel service returned an unexpected offer.');
  return {
    id: offer.id,
    driverId: offer.driverId,
    by: offer.by as ParcelOffer['by'],
    amount: offer.amount,
    status: offer.status as ParcelOffer['status'],
    createdAt: offer.createdAt,
    expiresAt: offer.expiresAt as string | null,
    carriedFrom: (offer.carriedFrom as string | null) ?? null,
  };
}
