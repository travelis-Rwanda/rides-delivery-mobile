import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseMatching,
  parseParcelOffer,
  type ParcelMatching,
  type ParcelOffer,
} from '../src/features/parcel/api';
import {
  assertParcelResponse,
  counterAmount,
  customerOfferState,
  negotiationVersion,
  responseObserved,
} from '../src/features/parcel/negotiation';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const offer = (changes: Partial<ParcelOffer> = {}): ParcelOffer => ({
  id: id(1),
  driverId: id(2),
  by: 'driver',
  amount: 3000,
  status: 'pending',
  createdAt: '2026-12-14T10:00:00Z',
  expiresAt: null,
  carriedFrom: null,
  ...changes,
});
const negotiation = (
  changes: Partial<ParcelMatching> = {},
): ParcelMatching => ({
  id: id(3),
  requestId: id(4),
  minimumFare: 2500,
  status: 'open',
  assignment: {
    order: [id(2), id(5)],
    basis: 'cheapest',
    currentDriverId: id(2),
    triedDriverIds: [],
  },
  messageCounts: { customer: 0, driver: 1 },
  offers: [offer()],
  lockedFare: null,
  lockedOfferId: null,
  ...changes,
});

test('RWF input accepts grouped whole amounts and rejects decimals, exponents, negatives and overflow', () => {
  assert.equal(counterAmount(' 2,600 ', 2500), 2600);
  assert.equal(counterAmount('2 600', 2500), 2600);
  for (const input of ['', '2.5', '1e4', '-2500', 'Infinity', '2147483648'])
    assert.throws(() => counterAmount(input, 2500));
  assert.throws(() => counterAmount('2499', 2500), /at least RWF 2,500/);
});

test('only the current driver’s pending offer can be accepted or countered', () => {
  const current = negotiation();
  assert.equal(customerOfferState(current).canAccept, true);
  assert.equal(customerOfferState(current).canCounter, true);
  assert.throws(
    () => assertParcelResponse(current, { kind: 'accept', offerId: id(9) }),
    /changed/,
  );
  assert.equal(
    customerOfferState(
      negotiation({ offers: [offer({ status: 'countered' })] }),
    ).canAccept,
    false,
  );
  assert.equal(
    customerOfferState(negotiation({ offers: [offer({ driverId: id(5) })] }))
      .canAccept,
    false,
  );
});

test('a pending customer counteroffer waits for a driver and cannot be accepted by its author', () => {
  const current = negotiation({
    offers: [
      offer({ status: 'countered' }),
      offer({ id: id(6), by: 'customer', expiresAt: '2026-12-14T10:00:20Z' }),
    ],
    messageCounts: { customer: 1, driver: 1 },
  });
  const state = customerOfferState(current, Date.parse('2026-12-14T10:00:05Z'));
  assert.equal(state.canAccept, false);
  assert.equal(state.canCounter, false);
  assert.equal(state.secondsLeft, 15);
  assert.throws(
    () => assertParcelResponse(current, { kind: 'accept', offerId: id(6) }),
    /changed/,
  );
});

test('message counts restrict counters without preventing acceptance of a driver offer', () => {
  const current = negotiation({ messageCounts: { customer: 3, driver: 3 } });
  assert.equal(customerOfferState(current).canAccept, true);
  assert.equal(customerOfferState(current).canCounter, false);
  assert.throws(
    () =>
      assertParcelResponse(current, {
        kind: 'counter',
        offerId: id(1),
        amount: 2600,
      }),
    /all three/,
  );
  assert.doesNotThrow(() =>
    assertParcelResponse(current, { kind: 'accept', offerId: id(1) }),
  );
});

test('expired offers disable actions, but do not advance drivers locally', () => {
  const current = negotiation({
    offers: [offer({ expiresAt: '2026-12-14T10:00:20Z' })],
  });
  const state = customerOfferState(current, Date.parse('2026-12-14T10:00:21Z'));
  assert.equal(state.expired, true);
  assert.equal(state.canAccept, false);
  assert.equal(state.secondsLeft, 0);
  assert.equal(current.assignment.currentDriverId, id(2));
  assert.equal(current.offers[0].status, 'pending');
});

test('final customer offers without a deadline retain the server’s no-countdown rule', () => {
  const current = negotiation({
    offers: [offer({ by: 'customer', expiresAt: null })],
    messageCounts: { customer: 3, driver: 3 },
  });
  assert.equal(customerOfferState(current).secondsLeft, null);
  assert.equal(customerOfferState(current).expired, false);
});

test('acceptance is confirmed only by the matching locked offer ID', () => {
  const before = negotiation();
  const accepted = negotiation({
    status: 'locked',
    lockedFare: 3000,
    lockedOfferId: id(1),
    offers: [offer({ status: 'accepted' })],
  });
  assert.equal(
    responseObserved(before, accepted, { kind: 'accept', offerId: id(1) }),
    true,
  );
  assert.equal(
    responseObserved(before, accepted, { kind: 'accept', offerId: id(8) }),
    false,
  );
  assert.throws(
    () => assertParcelResponse(accepted, { kind: 'accept', offerId: id(1) }),
    /already agreed/,
  );
  assert.equal(parseMatching(accepted, id(4)).lockedFare, 3000);
});

test('lost counter responses are recovered only from new matching customer offers', () => {
  const before = negotiation();
  const intent = { kind: 'counter' as const, offerId: id(1), amount: 2600 };
  const after = negotiation({
    offers: [
      offer({ status: 'countered' }),
      offer({ id: id(6), by: 'customer', amount: 2600 }),
    ],
    messageCounts: { customer: 1, driver: 1 },
  });
  assert.equal(responseObserved(before, after, intent), true);
  assert.equal(responseObserved(after, after, intent), false);
  assert.equal(
    responseObserved(
      before,
      negotiation({
        offers: [
          offer({ id: id(7), driverId: id(5), by: 'customer', amount: 2600 }),
        ],
      }),
      intent,
    ),
    false,
  );
  assert.notEqual(negotiationVersion(before), negotiationVersion(after));
});

test('single-offer counter responses preserve expiry and carried-driver details', () => {
  const raw = offer({
    by: 'customer',
    expiresAt: '2026-12-14T10:00:20Z',
    carriedFrom: id(5),
  });
  assert.deepEqual(parseParcelOffer(raw), raw);
  assert.throws(() => parseParcelOffer({ ...raw, amount: 0 }));
  assert.throws(() => parseParcelOffer({ ...raw, amount: 2147483648 }));
  assert.throws(() => parseParcelOffer({ ...raw, expiresAt: 'invalid' }));
});

test('negotiation parsing requires message counts and a consistent accepted offer', () => {
  assert.throws(() =>
    parseMatching({ ...negotiation(), messageCounts: undefined }, id(4)),
  );
  assert.throws(() =>
    parseMatching(
      { ...negotiation(), messageCounts: { customer: 4, driver: 1 } },
      id(4),
    ),
  );
  assert.throws(() =>
    parseMatching(
      {
        ...negotiation(),
        status: 'locked',
        lockedFare: 3000,
        lockedOfferId: id(1),
      },
      id(4),
    ),
  );
  assert.throws(() =>
    parseMatching({ ...negotiation(), offers: [offer(), offer()] }, id(4)),
  );
});
