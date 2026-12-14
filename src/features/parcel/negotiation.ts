import type { ParcelMatching, ParcelOffer } from './api';

export const maximumOfferAmount = 2_147_483_647;
export type ParcelResponse =
  | { kind: 'counter'; offerId: string; amount: number }
  | { kind: 'accept'; offerId: string };

export function currentParcelOffer(
  negotiation: ParcelMatching,
): ParcelOffer | undefined {
  const offer = negotiation.offers.at(-1);
  return offer?.driverId === negotiation.assignment.currentDriverId &&
    offer.status === 'pending'
    ? offer
    : undefined;
}

export function customerOfferState(
  negotiation: ParcelMatching,
  now = Date.now(),
) {
  const offer = currentParcelOffer(negotiation);
  const expired = !!offer?.expiresAt && Date.parse(offer.expiresAt) <= now;
  const canAccept =
    negotiation.status === 'open' && offer?.by === 'driver' && !expired;
  return {
    offer,
    expired,
    canAccept: !!canAccept,
    canCounter: !!canAccept && negotiation.messageCounts.customer < 3,
    remaining: Math.max(0, 3 - negotiation.messageCounts.customer),
    secondsLeft: offer?.expiresAt
      ? Math.max(0, Math.ceil((Date.parse(offer.expiresAt) - now) / 1000))
      : null,
  };
}

export function counterAmount(input: string, minimum: number): number {
  const digits = input.trim().replace(/[,\s]/g, '');
  if (!/^\d+$/.test(digits)) throw new Error('Enter a whole amount in RWF.');
  const amount = Number(digits);
  if (
    !Number.isSafeInteger(amount) ||
    amount < 1 ||
    amount > maximumOfferAmount
  )
    throw new Error('Enter a valid whole amount in RWF.');
  if (amount < minimum)
    throw new Error(
      `Your offer must be at least RWF ${minimum.toLocaleString('en-US')}.`,
    );
  return amount;
}

export function assertParcelResponse(
  negotiation: ParcelMatching,
  response: ParcelResponse,
  now = Date.now(),
) {
  const state = customerOfferState(negotiation, now);
  if (negotiation.status === 'locked')
    throw new Error(
      'This fare is already agreed. Refresh to see the latest details.',
    );
  if (!state.canAccept || state.offer?.id !== response.offerId)
    throw new Error(
      'This offer has changed or is no longer open. Review the latest offer.',
    );
  if (response.kind === 'counter') {
    if (!state.canCounter)
      throw new Error(
        'You have used all three counteroffers with this driver. Accept their offer or wait for an update.',
      );
    counterAmount(String(response.amount), negotiation.minimumFare);
  }
  return state.offer;
}

export function responseObserved(
  before: ParcelMatching,
  after: ParcelMatching,
  response: ParcelResponse,
) {
  if (response.kind === 'accept')
    return (
      after.status === 'locked' && after.lockedOfferId === response.offerId
    );
  const oldIds = new Set(before.offers.map((offer) => offer.id));
  return after.offers.some(
    (offer) =>
      !oldIds.has(offer.id) &&
      offer.by === 'customer' &&
      offer.driverId === before.assignment.currentDriverId &&
      offer.amount === response.amount,
  );
}

export function negotiationVersion(negotiation: ParcelMatching) {
  return JSON.stringify([
    negotiation.status,
    negotiation.assignment.currentDriverId,
    negotiation.lockedOfferId,
    negotiation.messageCounts.customer,
    negotiation.messageCounts.driver,
    negotiation.offers.map(({ id, status }) => [id, status]),
  ]);
}
