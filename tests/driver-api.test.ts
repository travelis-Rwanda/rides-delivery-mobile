import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuthApiError, postAuthenticated } from '../src/features/auth/api';
import { workspaceHome, workspaceProfile } from '../src/features/auth/routing';
import {
  parseDriverAssignments,
  parseDriverTrip,
  driverOfferState,
  assertDriverResponse,
  respondAsDriver,
  advanceDriverTrip,
} from '../src/features/driver-workspace/api';
import {
  proofForm,
  proofPhotoInput,
} from '../src/features/driver-workspace/proof';
import type { ParcelMatching, ParcelOffer } from '../src/features/parcel/api';
import type { ParcelTrip } from '../src/features/parcel/tripApi';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const driver = id(2),
  request = id(1);
const offer = (patch: Partial<ParcelOffer> = {}): ParcelOffer => ({
  id: id(4),
  driverId: driver,
  by: 'customer',
  amount: 3000,
  status: 'pending',
  createdAt: '2026-12-16T10:00:00Z',
  expiresAt: null,
  carriedFrom: null,
  ...patch,
});
const negotiation = (patch: Partial<ParcelMatching> = {}): ParcelMatching => ({
  id: id(3),
  requestId: request,
  status: 'open',
  minimumFare: 2500,
  assignment: {
    currentDriverId: driver,
    order: [driver, id(9)],
    basis: 'cheapest',
    triedDriverIds: [],
  },
  messageCounts: { customer: 1, driver: 1 },
  lockedFare: null,
  lockedOfferId: null,
  offers: [offer()],
  ...patch,
});
const trip = (patch: Partial<ParcelTrip> = {}): ParcelTrip => ({
  requestId: request,
  driverId: driver,
  total: 3590,
  negotiated: 3000,
  driverFare: 2700,
  status: 'booked',
  history: [{ status: 'booked', at: '2026-12-16T10:00:00Z' }],
  pickupConfirmedAt: null,
  proofPhoto: null,
  tip: 0,
  rating: null,
  createdAt: '2026-12-16T10:00:00Z',
  completedAt: null,
  ...patch,
});
test('only authenticated driver roles choose the driver workspace; other roles use customer defaults', () => {
  assert.equal(workspaceHome('driver'), '/driver-workspace');
  assert.equal(workspaceProfile('driver'), '/driver-workspace/profile');
  for (const role of [
    'customer',
    'admin',
    'shopkeeper',
    'restaurant',
    undefined,
  ]) {
    assert.equal(workspaceHome(role), '/');
    assert.equal(workspaceProfile(role), '/profile');
  }
});
test('assignment summaries support locked jobs with no offer history and reject another driver', () => {
  const summary = negotiation({
    status: 'locked',
    lockedFare: 3000,
    lockedOfferId: id(4),
    offers: [],
  });
  assert.equal(parseDriverAssignments([summary], driver)[0].lockedFare, 3000);
  assert.throws(() => parseDriverAssignments([summary], id(9)));
  assert.throws(() => parseDriverAssignments([summary, summary], driver));
});
test('a driver cannot respond to their own offer, another driver’s assignment, an expired offer, or a used message budget', () => {
  assert.equal(driverOfferState(negotiation(), driver).canRespond, true);
  for (const n of [
    negotiation({ offers: [offer({ by: 'driver' })] }),
    negotiation({ offers: [offer({ expiresAt: '2020-01-01T00:00:00Z' })] }),
  ])
    assert.throws(() =>
      assertDriverResponse(n, driver, { kind: 'accept', offerId: id(4) }),
    );
  assert.throws(() =>
    assertDriverResponse(negotiation(), id(9), {
      kind: 'accept',
      offerId: id(4),
    }),
  );
  const final = negotiation({ messageCounts: { customer: 3, driver: 3 } });
  assertDriverResponse(final, driver, { kind: 'accept', offerId: id(4) });
  assertDriverResponse(final, driver, { kind: 'decline', offerId: id(4) });
  assert.throws(() =>
    assertDriverResponse(final, driver, {
      kind: 'counter',
      offerId: id(4),
      amount: 3000,
    }),
  );
  assert.throws(() =>
    assertDriverResponse(negotiation(), driver, {
      kind: 'counter',
      offerId: id(4),
      amount: 2499,
    }),
  );
});
test('fresh offer preflight prevents a stale UI response from sending a POST', async () => {
  let posts = 0;
  await assert.rejects(
    respondAsDriver(
      {
        get: async () => negotiation({ offers: [offer({ id: id(8) })] }),
        post: async () => {
          posts++;
          return {};
        },
      },
      request,
      driver,
      { kind: 'accept', offerId: id(4) },
    ),
  );
  assert.equal(posts, 0);
});
test('acceptance recovers a lost response using GET without replay', async () => {
  let current = negotiation(),
    posts = 0;
  const result = await respondAsDriver(
    {
      get: async () => current,
      post: async () => {
        posts++;
        current = negotiation({
          status: 'locked',
          lockedFare: 3000,
          lockedOfferId: id(4),
          offers: [offer({ status: 'accepted' })],
        });
        throw new Error('Lost response');
      },
    },
    request,
    driver,
    { kind: 'accept', offerId: id(4) },
  );
  assert.equal(result?.status, 'locked');
  assert.equal(posts, 1);
});
test('counteroffers accept the deployed single-offer response and fetch authoritative negotiation state', async () => {
  let current = negotiation(),
    posts = 0;
  const counter = offer({ id: id(5), by: 'driver', amount: 3200 });
  const result = await respondAsDriver(
    {
      get: async () => current,
      post: async (path, body) => {
        assert.equal(path, `/delivery-requests/${request}/negotiation/offers`);
        assert.deepEqual(body, { amount: 3200, expectedOfferId: id(4) });
        posts++;
        current = negotiation({
          offers: [offer({ status: 'countered' }), counter],
          messageCounts: { customer: 1, driver: 2 },
        });
        return counter;
      },
    },
    request,
    driver,
    { kind: 'counter', offerId: id(4), amount: 3200 },
  );
  assert.equal(result?.messageCounts.driver, 2);
  assert.equal(posts, 1);
});
test('lost decline responses recover by checking the authenticated driver’s remaining assignments', async () => {
  let sent = false,
    posts = 0;
  const result = await respondAsDriver(
    {
      get: async (path) => {
        if (path === '/drivers/me/jobs') return [];
        if (sent) throw new AuthApiError(403, 'No longer assigned');
        return negotiation();
      },
      post: async () => {
        sent = true;
        posts++;
        throw new Error('Connection lost');
      },
    },
    request,
    driver,
    { kind: 'decline', offerId: id(4) },
  );
  assert.equal(result, null);
  assert.equal(posts, 1);
});
test('an unknown driver response is reported without an automatic retry', async () => {
  let posts = 0;
  await assert.rejects(
    respondAsDriver(
      {
        get: async () => negotiation(),
        post: async () => {
          posts++;
          throw new Error('Timeout');
        },
      },
      request,
      driver,
      { kind: 'counter', offerId: id(4), amount: 3200 },
    ),
    /Timeout/,
  );
  assert.equal(posts, 1);
});
test('trip ownership and forward-only stages are checked before a driver write', async () => {
  assert.throws(() => parseDriverTrip(trip(), request, id(9)));
  let posts = 0;
  await assert.rejects(
    advanceDriverTrip(
      {
        get: async () => trip(),
        post: async () => {
          posts++;
          return {};
        },
      },
      request,
      driver,
      { kind: 'pickup' },
    ),
  );
  assert.equal(posts, 0);
});
test('start driving and pickup recover lost responses, with no replay for completed stages', async () => {
  let current = trip(),
    posts = 0;
  const next = trip({
    status: 'on-the-way',
    history: [
      ...trip().history,
      { status: 'on-the-way', at: '2026-12-16T10:01:00Z' },
    ],
  });
  const io = {
    get: async () => current,
    post: async () => {
      posts++;
      current = next;
      throw new Error('Lost response');
    },
  };
  assert.equal(
    (await advanceDriverTrip(io, request, driver, { kind: 'start' })).status,
    'on-the-way',
  );
  await advanceDriverTrip(io, request, driver, { kind: 'start' });
  assert.equal(posts, 1);
});
test('proof photos validate size/type and produce multipart data without a custom content-type boundary', async (t) => {
  const file = new File(['photo-bytes'], 'proof.png', { type: 'image/png' });
  const asset = {
    uri: 'blob:proof',
    file,
    mimeType: 'image/png',
    width: 1,
    height: 1,
  } as Parameters<typeof proofForm>[0];
  const form = proofForm(asset);
  assert(form.get('photo') instanceof File);
  assert.throws(() =>
    proofPhotoInput({ ...asset, file: undefined, fileSize: 6 * 1024 * 1024 }),
  );
  assert.throws(() =>
    proofPhotoInput({
      ...asset,
      file: undefined,
      mimeType: 'image/svg+xml',
      fileSize: 10,
    }),
  );
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, init: RequestInit) => {
      assert.equal(init.body, form);
      assert.equal(
        (init.headers as Record<string, string>).Authorization,
        'Bearer driver-token',
      );
      assert.equal(
        (init.headers as Record<string, string>)['Content-Type'],
        undefined,
      );
      return new Response('{}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  );
  await postAuthenticated(
    'https://delivery.example.test/api',
    'driver-token',
    `/trips/${request}/deliver`,
    form,
  );
});
test('delivering posts the proof body only after verifying an in-transit trip', async () => {
  const current = trip({
    status: 'in-transit',
    history: [
      ...trip().history,
      { status: 'on-the-way', at: '2026-12-16T10:01:00Z' },
      { status: 'in-transit', at: '2026-12-16T10:02:00Z' },
    ],
  });
  const delivered = {
    ...current,
    status: 'delivered' as const,
    history: [
      ...current.history,
      { status: 'delivered' as const, at: '2026-12-16T10:03:00Z' },
    ],
    proofPhoto: '/proof.png',
  };
  const form = new FormData();
  form.append('photo', new File(['photo'], 'proof.png', { type: 'image/png' }));
  const result = await advanceDriverTrip(
    {
      get: async () => current,
      post: async (path, body) => {
        assert.equal(path, `/trips/${request}/deliver`);
        assert.equal(body, form);
        return delivered;
      },
    },
    request,
    driver,
    { kind: 'deliver', photo: form },
  );
  assert.equal(result.status, 'delivered');
});
