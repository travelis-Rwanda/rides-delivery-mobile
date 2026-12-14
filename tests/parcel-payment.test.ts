import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuthApiError } from '../src/features/auth/api';
import {
  cancelParcelPayment,
  parsePayment,
  parsePaymentIntent,
  paymentInput,
  readParcelPayment,
  startParcelPayment,
  type PaymentIO,
  type PaymentIntent,
  type ServerAttempt,
  type ServerPayment,
} from '../src/features/parcel/paymentApi';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const requestId = id(1);
const attempt = (patch: Partial<ServerAttempt> = {}): ServerAttempt => ({
  id: id(2),
  method: 'mtn_momo',
  phone: '+250788123456',
  amount: 3590,
  status: 'pending',
  createdAt: '2026-12-14T10:00:00Z',
  expiresAt: '2026-12-14T10:02:00Z',
  failureReason: null,
  ...patch,
});
const payment = (patch: Partial<ServerPayment> = {}): ServerPayment => ({
  id: requestId,
  requestId,
  scope: 'delivery',
  amount: 3590,
  status: 'pending',
  attempts: [attempt()],
  ...patch,
});
const input = paymentInput('mtn_momo', '0788 123 456');
function harness() {
  const state = {
    intent: null as PaymentIntent | null,
    payment: null as ServerPayment | null,
    posts: 0,
    saves: 0,
  };
  const io: PaymentIO = {
    get: async () => {
      if (!state.payment) throw new AuthApiError(404, 'Payment not found');
      return state.payment;
    },
    post: async (path, body) => {
      state.posts++;
      assert(state.intent || path.endsWith('/cancel'));
      if (path.endsWith('/cancel'))
        state.payment = payment({
          status: 'cancelled',
          attempts: [attempt({ status: 'cancelled' })],
        });
      else {
        assert.deepEqual(body, input);
        state.payment = payment();
      }
      return state.payment;
    },
    readIntent: async () => state.intent,
    saveIntent: async (intent) => {
      state.saves++;
      state.intent = intent;
    },
    clearIntent: async () => {
      state.intent = null;
    },
  };
  return { io, state };
}

test('payment input normalises the phone and sends only method and phone', () => {
  assert.deepEqual(input, { method: 'mtn_momo', phone: '+250788123456' });
  assert.deepEqual(paymentInput('airtel_money', '+250 722 123 456'), {
    method: 'airtel_money',
    phone: '+250722123456',
  });
  for (const phone of ['', '123', '+254788123456', 'hello'])
    assert.throws(() => paymentInput('mtn_momo', phone));
});

test('handles the deployed stale POST envelope without falsely showing success', () => {
  assert.equal(
    parsePayment(payment({ status: 'none' }), requestId).status,
    'pending',
  );
  assert.equal(
    parsePayment(payment({ status: 'failed' }), requestId).status,
    'pending',
  );
  assert.equal(
    parsePayment(
      payment({
        status: 'pending',
        attempts: [attempt({ status: 'succeeded' })],
      }),
      requestId,
    ).status,
    'pending',
  );
  assert.equal(
    parsePayment(
      payment({
        status: 'succeeded',
        attempts: [attempt({ status: 'succeeded' })],
      }),
      requestId,
    ).status,
    'succeeded',
  );
  assert.throws(() =>
    parsePayment(payment({ status: 'succeeded' }), requestId),
  );
  assert.throws(() =>
    parsePayment(
      payment({
        status: 'failed',
        attempts: [
          attempt({ status: 'succeeded' }),
          attempt({
            id: id(3),
            status: 'failed',
            createdAt: '2026-12-14T10:03:00Z',
          }),
        ],
      }),
      requestId,
    ),
  );
});

test('rejects foreign payment IDs, tip scopes, malformed totals and duplicate attempts', () => {
  for (const patch of [
    { id: id(9) },
    { requestId: id(9) },
    { scope: 'tip' },
    { amount: 0 },
    { amount: 1.5 },
    { attempts: [attempt({ amount: 3000 })] },
    { attempts: [attempt(), attempt()] },
    { attempts: [attempt({ status: 'none' as never })] },
  ])
    assert.throws(() => parsePayment({ ...payment(), ...patch }, requestId));
  const optional = {
    ...attempt(),
    expiresAt: undefined,
    failureReason: undefined,
  };
  assert.equal(
    parsePayment(payment({ attempts: [optional as never] }), requestId)
      .attempts[0].expiresAt,
    null,
  );
});

test('durable intent parsing fails closed for corrupt saved data', () => {
  assert.equal(parsePaymentIntent(null), null);
  assert.deepEqual(parsePaymentIntent('{"previousAttemptIds":[]}'), {
    previousAttemptIds: [],
  });
  for (const value of ['', '{}', '{"previousAttemptIds":["wrong"]}'])
    assert.throws(() => parsePaymentIntent(value));
});

test('starts once, using the server total rather than the frontend fare', async () => {
  const { io, state } = harness();
  const result = await startParcelPayment(io, requestId, input);
  assert.equal(result.payment?.amount, 3590);
  assert.equal(state.posts, 1);
  assert.equal(state.saves, 1);
  assert.equal(state.intent, null);
  await startParcelPayment(io, requestId, input);
  assert.equal(state.posts, 1);
});

test('existing success or open attempt prevents a second payment POST', async () => {
  for (const status of ['initiated', 'pending', 'succeeded'] as const) {
    const { io, state } = harness();
    state.payment = payment({ status, attempts: [attempt({ status })] });
    const result = await startParcelPayment(io, requestId, input);
    assert.equal(result.payment?.status, status);
    assert.equal(state.posts, 0);
  }
});

test('a failed preflight or journal write never starts a payment', async () => {
  for (const failure of ['read', 'save']) {
    const { io, state } = harness();
    if (failure === 'read')
      io.get = async () => {
        throw new AuthApiError(403, 'Forbidden');
      };
    else
      io.saveIntent = async () => {
        throw new Error('Storage unavailable');
      };
    await assert.rejects(startParcelPayment(io, requestId, input));
    assert.equal(state.posts, 0);
  }
});

test('lost POST response recovers a pending or succeeded payment using GET', async () => {
  for (const status of ['pending', 'succeeded'] as const) {
    const { io, state } = harness();
    io.post = async () => {
      state.posts++;
      state.payment = payment({ status, attempts: [attempt({ status })] });
      throw new Error('Connection lost');
    };
    const recovered = await startParcelPayment(io, requestId, input);
    assert.equal(recovered.payment?.status, status);
    assert.equal(state.posts, 1);
    assert.equal(state.intent, null);
  }
});

test('an ambiguous payment stays blocked across reloads and a 404 does not clear it', async () => {
  const { io, state } = harness();
  io.post = async () => {
    state.posts++;
    throw new Error('Timeout');
  };
  await assert.rejects(startParcelPayment(io, requestId, input));
  assert(state.intent);
  const reloadedIO = { ...io };
  assert.equal(
    (await readParcelPayment(reloadedIO, requestId)).unconfirmed,
    true,
  );
  await assert.rejects(
    startParcelPayment(reloadedIO, requestId, input),
    /unconfirmed/,
  );
  assert.equal(state.posts, 1);
  state.payment = payment();
  assert.equal(
    (await readParcelPayment(reloadedIO, requestId)).unconfirmed,
    false,
  );
  assert.equal(state.intent, null);
});

test('an old failed attempt cannot resolve an uncertain retry; a new failed attempt can', async () => {
  const { io, state } = harness();
  state.payment = payment({
    status: 'failed',
    attempts: [attempt({ status: 'failed' })],
  });
  state.intent = { previousAttemptIds: [id(2)] };
  assert.equal((await readParcelPayment(io, requestId)).unconfirmed, true);
  state.payment.attempts.push(
    attempt({ id: id(3), status: 'failed', createdAt: '2026-12-14T10:03:00Z' }),
  );
  assert.equal((await readParcelPayment(io, requestId)).unconfirmed, false);
});

test('provider failure after creating an attempt is recovered and permits an explicit retry', async () => {
  const { io, state } = harness();
  io.post = async () => {
    state.posts++;
    state.payment = payment({
      status: 'failed',
      attempts: [
        attempt({ status: 'failed', failureReason: 'Provider unavailable' }),
      ],
    });
    throw new AuthApiError(503, 'Provider unavailable');
  };
  const result = await startParcelPayment(io, requestId, input);
  assert.equal(result.payment?.status, 'failed');
  assert.equal(result.unconfirmed, false);
  assert.equal(state.intent, null);
});

test('definitive validation rejection permits retry; server errors retain the durable check', async () => {
  for (const status of [422, 409, 503]) {
    const { io, state } = harness();
    io.post = async () => {
      throw new AuthApiError(status, 'Rejected');
    };
    await assert.rejects(startParcelPayment(io, requestId, input));
    assert.equal(state.intent !== null, status === 503);
  }
});

test('cancel is preflight checked, and a lost cancel response is recovered without replay', async () => {
  const { io, state } = harness();
  state.payment = payment();
  const post = io.post;
  io.post = async (path, body) => {
    await post(path, body);
    throw new Error('Lost response');
  };
  assert.equal(
    (await cancelParcelPayment(io, requestId, id(2))).payment?.status,
    'cancelled',
  );
  assert.equal(state.posts, 1);
  await cancelParcelPayment(io, requestId, id(2));
  assert.equal(state.posts, 1);
});

test('a payment that succeeds before cancel is not cancelled or submitted again', async () => {
  const { io, state } = harness();
  state.payment = payment({
    status: 'succeeded',
    attempts: [attempt({ status: 'succeeded' })],
  });
  assert.equal(
    (await cancelParcelPayment(io, requestId, id(2))).payment?.status,
    'succeeded',
  );
  assert.equal(state.posts, 0);
});
