import { isParcelId } from './api';

export const tripLabels = {
  booked: 'Driver booked',
  'on-the-way': 'Driver on the way',
  'in-transit': 'Parcel in transit',
  delivered: 'Parcel delivered',
  completed: 'Delivery completed',
} as const;
export type TripStatus = keyof typeof tripLabels;
export type ParcelTrip = {
  requestId: string;
  driverId: string;
  total: number;
  negotiated: number;
  driverFare: number;
  status: TripStatus;
  history: { status: TripStatus; at: string }[];
  pickupConfirmedAt: string | null;
  proofPhoto: string | null;
  tip: number;
  rating: { stars: number; review: string | null; at: string } | null;
  createdAt: string;
  completedAt: string | null;
};
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const date = (v: unknown): v is string =>
  typeof v === 'string' && Number.isFinite(Date.parse(v));
const money = (v: unknown): v is number =>
  Number.isSafeInteger(v) && Number(v) >= 0 && Number(v) <= 2147483647;
const status = (v: unknown): v is TripStatus =>
  typeof v === 'string' && Object.hasOwn(tripLabels, v);

export function parseTrip(value: unknown, requestId?: string): ParcelTrip {
  const fail = () =>
    new Error(
      'The delivery service returned an unexpected trip. Refresh to check its status.',
    );
  if (
    !object(value) ||
    !isParcelId(value.requestId) ||
    (requestId && value.requestId !== requestId) ||
    !isParcelId(value.driverId) ||
    !status(value.status) ||
    !money(value.total) ||
    value.total < 1 ||
    !money(value.negotiated) ||
    value.negotiated < 1 ||
    !money(value.driverFare) ||
    !money(value.tip) ||
    value.total < value.negotiated ||
    value.negotiated < value.driverFare ||
    !Array.isArray(value.history) ||
    !value.history.length ||
    (value.pickupConfirmedAt !== null && !date(value.pickupConfirmedAt)) ||
    (value.completedAt !== null && !date(value.completedAt)) ||
    (value.proofPhoto !== null && typeof value.proofPhoto !== 'string')
  )
    throw fail();
  let previous = -Infinity;
  const history = value.history.map((entry) => {
    if (
      !object(entry) ||
      !status(entry.status) ||
      !date(entry.at) ||
      Date.parse(entry.at) < previous
    )
      throw fail();
    previous = Date.parse(entry.at);
    return { status: entry.status, at: entry.at };
  });
  if (
    history.at(-1)?.status !== value.status ||
    history[0].status !== 'booked' ||
    new Set(history.map((h) => h.status)).size !== history.length
  )
    throw fail();
  const order = Object.keys(tripLabels);
  if (history.some((h, index) => order[index] !== h.status)) throw fail();
  let rating: ParcelTrip['rating'] = null;
  if (value.rating !== null) {
    const r = value.rating;
    if (
      !object(r) ||
      !Number.isInteger(r.stars) ||
      Number(r.stars) < 1 ||
      Number(r.stars) > 5 ||
      (r.review !== null &&
        (typeof r.review !== 'string' || r.review.length > 500)) ||
      !date(r.at)
    )
      throw fail();
    rating = {
      stars: r.stars as number,
      review: r.review as string | null,
      at: r.at,
    };
  }
  // Swagger omits createdAt; the booked event is an authoritative fallback.
  const createdAt = date(value.createdAt) ? value.createdAt : history[0].at;
  return {
    requestId: value.requestId,
    driverId: value.driverId,
    total: value.total,
    negotiated: value.negotiated,
    driverFare: value.driverFare,
    status: value.status,
    history,
    pickupConfirmedAt: value.pickupConfirmedAt as string | null,
    proofPhoto: value.proofPhoto as string | null,
    tip: value.tip,
    rating,
    createdAt,
    completedAt: value.completedAt as string | null,
  };
}

export function parseTrips(value: unknown) {
  if (!Array.isArray(value))
    throw new Error('Your delivery history could not be read.');
  const trips = value.map((v) => parseTrip(v));
  if (new Set(trips.map((t) => t.requestId)).size !== trips.length)
    throw new Error(
      'Your delivery history contains duplicate entries. Refresh to try again.',
    );
  return trips.sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
}
export type TripAction =
  | { kind: 'pickup' }
  | { kind: 'complete' }
  | { kind: 'rate'; stars: number; review: string };
export function tripActionDone(trip: ParcelTrip, action: TripAction) {
  if (action.kind === 'pickup') return !!trip.pickupConfirmedAt;
  if (action.kind === 'complete') return trip.status === 'completed';
  return (
    !!trip.rating &&
    trip.rating.stars === action.stars &&
    (trip.rating.review ?? '') === action.review.trim()
  );
}
export function assertTripAction(trip: ParcelTrip, action: TripAction) {
  if (
    action.kind === 'pickup' &&
    (trip.status !== 'in-transit' || trip.pickupConfirmedAt)
  )
    throw new Error(
      'Pickup can only be confirmed once, while your parcel is in transit.',
    );
  if (action.kind === 'complete' && trip.status !== 'delivered')
    throw new Error(
      'Confirm completion after the driver marks your parcel delivered.',
    );
  if (action.kind === 'rate') {
    if (trip.status !== 'completed' || trip.rating)
      throw new Error('You can rate a completed delivery once.');
    if (
      !Number.isInteger(action.stars) ||
      action.stars < 1 ||
      action.stars > 5 ||
      action.review.trim().length > 500
    )
      throw new Error(
        'Choose 1–5 stars and keep your review within 500 characters.',
      );
  }
}

export async function performTripAction(
  io: {
    get: (path: `/${string}`) => Promise<unknown>;
    post: (path: `/${string}`, body?: unknown) => Promise<unknown>;
  },
  requestId: string,
  action: TripAction,
) {
  const read = async () =>
    parseTrip(await io.get(`/trips/${requestId}`), requestId);
  const before = await read();
  if (tripActionDone(before, action)) return before;
  assertTripAction(before, action);
  const endpoint =
    action.kind === 'pickup'
      ? 'confirm-pickup'
      : action.kind === 'complete'
        ? 'complete'
        : 'rating';
  try {
    const after = parseTrip(
      await io.post(
        `/trips/${requestId}/${endpoint}`,
        action.kind === 'rate'
          ? { stars: action.stars, review: action.review.trim() }
          : undefined,
      ),
      requestId,
    );
    if (!tripActionDone(after, action))
      throw new Error(
        'The delivery update could not be confirmed. Refresh its status.',
      );
    return after;
  } catch (error) {
    try {
      const fresh = await read();
      if (tripActionDone(fresh, action)) return fresh;
    } catch {
      /* Recover with GET only; never replay a customer action. */
    }
    throw error;
  }
}
