import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseTrip,
  parseTrips,
  assertTripAction,
  performTripAction,
  type ParcelTrip,
  type TripStatus,
} from '../src/features/parcel/tripApi';
import {
  AuthApiError,
  getProofPhotoAuthenticated,
} from '../src/features/auth/api';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const states: TripStatus[] = [
  'booked',
  'on-the-way',
  'in-transit',
  'delivered',
  'completed',
];
function trip(status: TripStatus = 'booked'): ParcelTrip {
  return {
    requestId: id(1),
    driverId: id(2),
    total: 3590,
    negotiated: 3000,
    driverFare: 2600,
    status,
    history: states
      .slice(0, states.indexOf(status) + 1)
      .map((status, index) => ({ status, at: `2026-12-14T10:0${index}:00Z` })),
    pickupConfirmedAt: null,
    proofPhoto:
      status === 'delivered' || status === 'completed'
        ? '/private/proof.png'
        : null,
    tip: 0,
    rating: null,
    createdAt: '2026-12-14T10:00:00Z',
    completedAt: status === 'completed' ? '2026-12-14T10:04:00Z' : null,
  };
}

test('trip parsing supports every server status and Swagger’s omitted createdAt', () => {
  for (const status of states)
    assert.equal(parseTrip(trip(status), id(1)).status, status);
  const raw = { ...trip(), createdAt: undefined };
  assert.equal(parseTrip(raw).createdAt, raw.history[0].at);
});
test('trip parser rejects foreign references, malformed money, out-of-order history and invalid ratings', () => {
  assert.throws(() => parseTrip(trip(), id(9)));
  for (const patch of [
    { total: -1 },
    { negotiated: 4000 },
    { driverFare: 4000 },
    { history: [] },
    { history: [{ status: 'completed', at: '2026-12-14T10:00:00Z' }] },
    { history: [{ status: 'booked', at: 'invalid' }] },
    { rating: { stars: 6, review: null, at: '2026-12-14T10:00:00Z' } },
    {
      history: [
        trip().history[0],
        { status: 'booked', at: '2026-12-14T10:01:00Z' },
      ],
    },
  ])
    assert.throws(() => parseTrip({ ...trip(), ...patch }));
});
test('account-wide history sorts newest first and rejects duplicate request IDs', () => {
  const later = {
    ...trip(),
    requestId: id(3),
    createdAt: '2026-12-15T10:00:00Z',
  };
  assert.deepEqual(
    parseTrips([trip(), later]).map((t) => t.requestId),
    [id(3), id(1)],
  );
  assert.throws(() => parseTrips([trip(), trip()]));
});
test('customer pickup, completion and rating actions enforce their lifecycle rules', () => {
  assertTripAction(trip('in-transit'), { kind: 'pickup' });
  assertTripAction(trip('delivered'), { kind: 'complete' });
  assertTripAction(trip('completed'), {
    kind: 'rate',
    stars: 5,
    review: 'Great',
  });
  assert.throws(() => assertTripAction(trip(), { kind: 'pickup' }));
  assert.throws(() =>
    assertTripAction(trip('in-transit'), { kind: 'complete' }),
  );
  assert.throws(() =>
    assertTripAction(trip('completed'), { kind: 'rate', stars: 0, review: '' }),
  );
  assert.throws(() =>
    assertTripAction(trip('completed'), {
      kind: 'rate',
      stars: 5,
      review: 'x'.repeat(501),
    }),
  );
});
test('pickup confirmation recovers a lost response with GET and never replays a POST', async () => {
  let current = trip('in-transit'),
    posts = 0;
  const io = {
    get: async () => current,
    post: async (path: string) => {
      assert.equal(path, `/trips/${id(1)}/confirm-pickup`);
      posts++;
      current = { ...current, pickupConfirmedAt: '2026-12-14T10:02:30Z' };
      throw new Error('Connection lost');
    },
  };
  const result = await performTripAction(io, id(1), { kind: 'pickup' });
  assert(result.pickupConfirmedAt);
  assert.equal(posts, 1);
  await performTripAction(io, id(1), { kind: 'pickup' });
  assert.equal(posts, 1);
});
test('completion moves a delivery to completed and an already completed trip sends no POST', async () => {
  let current = trip('delivered'),
    posts = 0;
  const io = {
    get: async () => current,
    post: async () => {
      posts++;
      current = trip('completed');
      return current;
    },
  };
  assert.equal(
    (await performTripAction(io, id(1), { kind: 'complete' })).status,
    'completed',
  );
  await performTripAction(io, id(1), { kind: 'complete' });
  assert.equal(posts, 1);
});
test('rating is trimmed and confirmed against the server; a different existing rating cannot be overwritten', async () => {
  let current = trip('completed'),
    posts = 0;
  const io = {
    get: async () => current,
    post: async (_path: string, body?: unknown) => {
      assert.deepEqual(body, { stars: 5, review: 'Great service' });
      posts++;
      current = {
        ...current,
        rating: {
          stars: 5,
          review: 'Great service',
          at: '2026-12-14T10:05:00Z',
        },
      };
      return current;
    },
  };
  await performTripAction(io, id(1), {
    kind: 'rate',
    stars: 5,
    review: ' Great service ',
  });
  await assert.rejects(
    performTripAction(io, id(1), { kind: 'rate', stars: 4, review: '' }),
    /once/,
  );
  assert.equal(posts, 1);
});
test('stale lifecycle or failed ownership preflight prevents customer writes', async () => {
  let posts = 0;
  const post = async () => {
    posts++;
    return trip();
  };
  await assert.rejects(
    performTripAction({ get: async () => trip('booked'), post }, id(1), {
      kind: 'complete',
    }),
  );
  await assert.rejects(
    performTripAction(
      {
        get: async () => {
          throw new AuthApiError(403, 'Not yours');
        },
        post,
      },
      id(1),
      { kind: 'complete' },
    ),
  );
  assert.equal(posts, 0);
});
test('an unknown customer action outcome is reported without replay', async () => {
  let posts = 0;
  await assert.rejects(
    performTripAction(
      {
        get: async () => trip('delivered'),
        post: async () => {
          posts++;
          throw new Error('Timeout');
        },
      },
      id(1),
      { kind: 'complete' },
    ),
    /Timeout/,
  );
  assert.equal(posts, 1);
});
test('proof photos use the authenticated endpoint, no credentials in URL, and preserve binary bytes across chunks', async (t) => {
  const bytes = Uint8Array.from({ length: 24589 }, (_, index) => index % 256);
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(
      url,
      `https://delivery.example.test/api/trips/${id(1)}/proof-photo`,
    );
    assert.equal(
      (init.headers as Record<string, string>).Authorization,
      'Bearer photo-token',
    );
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    return new Response(bytes, { headers: { 'Content-Type': 'image/png' } });
  });
  const result = await getProofPhotoAuthenticated(
    'https://delivery.example.test/api',
    'photo-token',
    id(1),
  );
  assert.equal(
    result,
    `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`,
  );
});
test('proof photo transport rejects executable content, oversized images and expired sessions', async (t) => {
  for (const response of [
    new Response('<svg></svg>', {
      headers: { 'Content-Type': 'image/svg+xml' },
    }),
    new Response('large', {
      headers: {
        'Content-Type': 'image/png',
        'Content-Length': String(9 * 1024 * 1024),
      },
    }),
    new Response(
      JSON.stringify({ error: { code: 'TOKEN_EXPIRED', message: 'Expired' } }),
      { status: 401 },
    ),
  ]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => response);
    await assert.rejects(
      getProofPhotoAuthenticated(
        'https://delivery.example.test/api',
        'token',
        id(1),
      ),
    );
    mock.mock.restore();
  }
});
