import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  authApiBase,
  getAccount,
  getAuthenticated,
  isExpiredSession,
  signInWithPassword,
} from '../src/features/auth/api';

const base = 'https://delivery.example.test/api';
const account = {
  id: 'customer-1',
  username: 'customer',
  email: 'customer@example.test',
  role: 'customer',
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
      { success: httpStatus === 200, data: account },
      { status: httpStatus },
    );
  });

  assert.deepEqual(await getAccount(base, 'token'), account);
  httpStatus = 401;
  await assert.rejects(getAccount(base, 'token'), isExpiredSession);
  httpStatus = 503;
  await assert.rejects(
    getAccount(base, 'token'),
    (error) => !isExpiredSession(error),
  );
});
