import { AuthApiError } from '../auth/api';
import {
  isParcelId,
  parseMatching,
  parseParcelJob,
  type ParcelMatching,
} from '../parcel/api';
import { currentParcelOffer, counterAmount } from '../parcel/negotiation';
import { parseTrip, type ParcelTrip } from '../parcel/tripApi';

const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const money = (v: unknown): v is number =>
  Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 2147483647;
export type DriverAssignment = {
  id: string;
  requestId: string;
  status: 'open' | 'locked';
  minimumFare: number;
  lockedFare: number | null;
};
export function parseDriverAssignments(
  value: unknown,
  driverId: string,
): DriverAssignment[] {
  if (!Array.isArray(value))
    throw new Error('The driver service returned an unexpected job list.');
  const jobs = value.map((v): DriverAssignment => {
    if (
      !object(v) ||
      !isParcelId(v.id) ||
      !isParcelId(v.requestId) ||
      !['open', 'locked'].includes(String(v.status)) ||
      !money(v.minimumFare) ||
      !object(v.assignment) ||
      v.assignment.currentDriverId !== driverId ||
      (v.status === 'locked' ? !money(v.lockedFare) : v.lockedFare !== null)
    )
      throw new Error('The driver service returned an unexpected assignment.');
    return {
      id: v.id,
      requestId: v.requestId,
      status: v.status as DriverAssignment['status'],
      minimumFare: v.minimumFare,
      lockedFare: v.lockedFare as number | null,
    };
  });
  if (new Set(jobs.map((j) => j.requestId)).size !== jobs.length)
    throw new Error(
      'Duplicate driver assignments were returned. Refresh your jobs.',
    );
  return jobs;
}
export function parseDriverParcel(value: unknown, requestId: string) {
  if (!object(value) || value.id !== requestId || !isParcelId(value.customerId))
    throw new Error('The assigned parcel details could not be verified.');
  if (
    value.service !== 'parcel' ||
    value.parcelDirection !== 'send' ||
    value.bookingSource !== null
  )
    throw new Error(
      'This workspace currently supports customer Send Parcel requests.',
    );
  return parseParcelJob(value, value.customerId);
}
export function parseDriverTrip(value: unknown, id: string, driverId: string) {
  const trip = parseTrip(value, id);
  if (trip.driverId !== driverId)
    throw new Error('This delivery is not assigned to your driver account.');
  return trip;
}
export function driverOfferState(
  n: ParcelMatching,
  driverId: string,
  now = Date.now(),
) {
  const offer = currentParcelOffer(n);
  const expired = !!offer?.expiresAt && Date.parse(offer.expiresAt) <= now;
  const canRespond =
    n.status === 'open' &&
    n.assignment.currentDriverId === driverId &&
    offer?.by === 'customer' &&
    !expired;
  return {
    offer,
    expired,
    canRespond: !!canRespond,
    canCounter: !!canRespond && n.messageCounts.driver < 3,
    remaining: Math.max(0, 3 - n.messageCounts.driver),
    secondsLeft: offer?.expiresAt
      ? Math.max(0, Math.ceil((Date.parse(offer.expiresAt) - now) / 1000))
      : null,
  };
}
export type DriverResponse =
  | { kind: 'accept'; offerId: string }
  | { kind: 'decline'; offerId: string }
  | { kind: 'counter'; offerId: string; amount: number };
export function assertDriverResponse(
  n: ParcelMatching,
  driverId: string,
  intent: DriverResponse,
) {
  const s = driverOfferState(n, driverId);
  if (!s.canRespond || s.offer?.id !== intent.offerId)
    throw new Error(
      'This customer offer has changed or expired. Refresh the job before responding.',
    );
  if (intent.kind === 'counter') {
    if (!s.canCounter)
      throw new Error(
        'Your three offers have been used. Accept or decline the customer’s offer.',
      );
    counterAmount(String(intent.amount), n.minimumFare);
  }
}
export function driverResponseObserved(
  before: ParcelMatching,
  after: ParcelMatching,
  driverId: string,
  intent: DriverResponse,
) {
  if (intent.kind === 'accept')
    return after.status === 'locked' && after.lockedOfferId === intent.offerId;
  if (intent.kind === 'decline')
    return after.assignment.currentDriverId !== driverId;
  const ids = new Set(before.offers.map((o) => o.id));
  return after.offers.some(
    (o) =>
      !ids.has(o.id) &&
      o.by === 'driver' &&
      o.driverId === driverId &&
      o.amount === intent.amount,
  );
}
type IO = {
  get: (path: `/${string}`) => Promise<unknown>;
  post: (path: `/${string}`, body?: unknown) => Promise<unknown>;
};
export async function respondAsDriver(
  io: IO,
  id: string,
  driverId: string,
  intent: DriverResponse,
) {
  const read = async () =>
    parseMatching(await io.get(`/delivery-requests/${id}/negotiation`), id);
  const before = await read();
  assertDriverResponse(before, driverId, intent);
  try {
    const result = await io.post(
      intent.kind === 'counter'
        ? `/delivery-requests/${id}/negotiation/offers`
        : `/offers/${intent.offerId}/${intent.kind}`,
      intent.kind === 'counter'
        ? { amount: intent.amount, expectedOfferId: intent.offerId }
        : undefined,
    );
    const after =
      intent.kind === 'counter' ? await read() : parseMatching(result, id);
    if (!driverResponseObserved(before, after, driverId, intent))
      throw new Error(
        'Your offer response could not be confirmed. Refresh the job.',
      );
    return after;
  } catch (error) {
    try {
      const fresh = await read();
      if (driverResponseObserved(before, fresh, driverId, intent)) return fresh;
    } catch {
      /* Use read-only recovery and never replay a response. */
    }
    if (intent.kind === 'decline') {
      try {
        if (
          !parseDriverAssignments(
            await io.get('/drivers/me/jobs'),
            driverId,
          ).some((j) => j.requestId === id)
        )
          return null;
      } catch {
        /* Keep the original error if assignment loss cannot be verified. */
      }
    }
    throw error;
  }
}
export type DriverTripAction =
  { kind: 'start' | 'pickup' } | { kind: 'deliver'; photo: FormData };
export async function advanceDriverTrip(
  io: IO,
  id: string,
  driverId: string,
  intent: DriverTripAction,
): Promise<ParcelTrip> {
  const read = async () =>
    parseDriverTrip(await io.get(`/trips/${id}`), id, driverId);
  const before = await read();
  const statuses = [
    'booked',
    'on-the-way',
    'in-transit',
    'delivered',
    'completed',
  ];
  const target =
    intent.kind === 'start'
      ? 'on-the-way'
      : intent.kind === 'pickup'
        ? 'in-transit'
        : 'delivered';
  const targetIndex = statuses.indexOf(target),
    current = statuses.indexOf(before.status);
  if (current >= targetIndex) return before;
  if (current !== targetIndex - 1)
    throw new Error(
      'The delivery has changed. Refresh before moving to the next step.',
    );
  try {
    const trip = parseDriverTrip(
      await io.post(
        `/trips/${id}/${intent.kind === 'start' ? 'start-driving' : intent.kind === 'pickup' ? 'pick-up' : 'deliver'}`,
        intent.kind === 'deliver' ? intent.photo : undefined,
      ),
      id,
      driverId,
    );
    if (statuses.indexOf(trip.status) < targetIndex)
      throw new Error('The delivery update could not be confirmed.');
    return trip;
  } catch (error) {
    try {
      const fresh = await read();
      if (statuses.indexOf(fresh.status) >= targetIndex) return fresh;
    } catch {
      /* Never replay trip or photo submissions. */
    }
    throw error;
  }
}
export function uncertainDriverResponse(error: unknown) {
  return !(
    error instanceof AuthApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408
  );
}
