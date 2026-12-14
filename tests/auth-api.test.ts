import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  authApiBase,
  getAccount,
  getAuthenticated,
  isExpiredSession,
  signInWithPassword,
  updateAccount,
  changeAccountPassword,
  type AccountProfile,
} from '../src/features/auth/api';

const base = 'https://delivery.example.test/api';
const account = {
  id: 'customer-1',
  username: 'customer',
  email: 'customer@example.test',
  role: 'customer',
};
const profile: AccountProfile = {
  ...account,
  role: 'customer',
  phoneNumber: '+250788123456',
  address: null,
  gender: null,
  categoryPreferences: [],
  isAvailable: false,
  isActive: true,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

test('sign-in uses the configured API and preserves the password exactly', async (t) => {
  assert.equal(authApiBase('https://delivery.example.test/', false), base);
  assert.equal(authApiBase(`${base}/`, false), base);
  assert.equal(authApiBase('http://delivery.example.test', false), null);
  assert.equal(
    authApiBase('http://localhost:3000', false),
    'http://localhost:3000/api',
  );

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, `${base}/auth/login`);
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(String(init.body)), {
      login: 'customer',
      password: ' a password ',
    });
    return Response.json({
      success: true,
      data: { user: account, token: 'token' },
    });
  });

  assert.deepEqual(
    await signInWithPassword(base, ' customer ', ' a password '),
    {
      account,
      token: 'token',
    },
  );
});

test('protected delivery reads send the bearer token and accept the trips array', async (t) => {
  const trips = [{ requestId: 'trip-1', status: 'booked' }];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, `${base}/trips?role=customer`);
    assert.equal(
      new Headers(init.headers).get('Authorization'),
      'Bearer token',
    );
    assert.equal(init.credentials, 'omit');
    return Response.json(trips);
  });

  assert.deepEqual(
    await getAuthenticated(base, 'token', '/trips?role=customer'),
    trips,
  );
});

test('session restoration distinguishes rejected credentials from temporary outages', async (t) => {
  let httpStatus = 200;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, `${base}/auth/me`);
    assert.equal(
      new Headers(init.headers).get('Authorization'),
      'Bearer token',
    );
    return Response.json(
      { success: httpStatus === 200, data: profile },
      { status: httpStatus },
    );
  });

  assert.deepEqual(await getAccount(base, 'token'), profile);
  httpStatus = 401;
  await assert.rejects(getAccount(base, 'token'), isExpiredSession);
  httpStatus = 503;
  await assert.rejects(
    getAccount(base, 'token'),
    (error) => !isExpiredSession(error),
  );
});

test('profile edits use PATCH and preserve fields omitted by the update response', async (t) => {
  const changes = {
    ...profile,
    address: 'Kigali',
    gender: 'prefer_not_to_say' as const,
  };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, `${base}/auth/profile`);
    assert.equal(init.method, 'PATCH');
    assert.equal(
      new Headers(init.headers).get('Authorization'),
      'Bearer token',
    );
    const sent = JSON.parse(String(init.body));
    assert.equal(sent.address, 'Kigali');
    assert.equal(sent.gender, 'prefer_not_to_say');
    assert.ok(!('role' in sent) && !('isActive' in sent) && !('id' in sent));
    return Response.json({
      success: true,
      data: {
        ...sent,
        id: profile.id,
        role: profile.role,
        isAvailable: false,
        updatedAt: '2026-12-11T10:00:00.000Z',
      },
    });
  });
  const result = await updateAccount(base, 'token', changes, profile);
  assert.equal(result.createdAt, profile.createdAt);
  assert.equal(result.isActive, true);
  assert.equal(result.address, 'Kigali');
});

test('an incorrect current password is distinguishable from an expired session', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'INVALID_PASSWORD' } }, { status: 401 }),
  );
  await assert.rejects(
    changeAccountPassword(base, 'token', 'wrong-password', 'new-password'),
    (error: unknown) => {
      assert.ok(
        error instanceof Error &&
          'code' in error &&
          error.code === 'INVALID_PASSWORD',
      );
      assert.match(error.message, /current password is incorrect/);
      return true;
    },
  );
});
