import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuthApiError, postAuthenticated } from '../src/features/auth/api';
import {
  parcelErrors,
  parcelPayload,
  parseMatching,
  parseParcelJob,
  uncertainCreation,
} from '../src/features/parcel/api';
import type { DeliveryRequest } from '../src/features/delivery/model';

const id = '5c958533-74bf-4286-b54d-9359ba246f84';
const customer = '9fbdb3fe-8336-49be-b1c0-d34c7c06bd01';
const driver = 'b448c703-a93a-4561-87fb-a47435185f6e';
const draft: DeliveryRequest = {
  id: 'local-draft',
  service: 'parcel',
  parcelDirection: 'send',
  pickup: ' Kacyiru ',
  destination: ' Remera ',
  pickupPoint: { latitude: -1.9358, longitude: 30.0846 },
  destinationPoint: { latitude: -1.9567, longitude: 30.1194 },
  description: ' Documents ',
  notes: ' Call on arrival ',
  size: 'Small',
  method: 'pickup',
  quantities: {},
  pickupContact: { name: ' Alice ', phone: '0788 123 456' },
  receiverContact: { name: 'Bob', phone: '0722 123 456' },
  createdAt: '2026-12-13T10:00:00Z',
  previewConfirmed: false,
};
const raw = {
  id,
  customerId: customer,
  service: 'parcel',
  parcelDirection: 'send',
  size: 'Small',
  pickup: 'Kacyiru',
  destination: 'Remera',
  pickupLatitude: -1.9358,
  pickupLongitude: 30.0846,
  destinationLatitude: -1.9567,
  destinationLongitude: 30.1194,
  pickupContactName: 'Alice',
  pickupContactPhone: '+250788123456',
  receiverContactName: 'Bob',
  receiverContactPhone: '+250722123456',
  description: 'Documents',
  notes: null,
  method: 'pickup',
  urgent: false,
  packaging: true,
  bookingSource: null,
  createdAt: '2026-12-13T10:00:00Z',
  previewConfirmed: true,
};
const matching = {
  id,
  requestId: id,
  minimumFare: 2500,
  status: 'open',
  assignment: {
    order: [driver],
    basis: 'nearest',
    currentDriverId: driver,
    triedDriverIds: [],
  },
  lockedFare: null,
  lockedOfferId: null,
  messageCounts: { customer: 0, driver: 1 },
  offers: [],
};

test('parcel creation uses the API whitelist, confirms after review, and normalizes contacts', () => {
  const payload = parcelPayload(draft);
  assert.equal(payload.service, 'parcel');
  assert.equal(payload.parcelDirection, 'send');
  assert.equal(payload.previewConfirmed, true);
  assert.equal(payload.pickup, 'Kacyiru');
  assert.equal(payload.pickupContact?.phone, '+250788123456');
  assert.equal(payload.receiverContact?.phone, '+250722123456');
  assert.equal(payload.vehicle, 'moto');
  assert.equal(payload.packaging, false);
  for (const key of [
    'id',
    'customerId',
    'createdAt',
    'bookingSource',
    'quantities',
    'price',
    'total',
  ])
    assert.equal(Object.hasOwn(payload, key), false);
});

test('live send requires valid pins, contacts, and a different destination', () => {
  assert.ok(parcelErrors({ ...draft, pickupPoint: undefined }).pickup);
  assert.ok(
    parcelErrors({ ...draft, destinationPoint: draft.pickupPoint }).destination,
  );
  assert.ok(
    parcelErrors({
      ...draft,
      pickupContact: { name: 'Alice', phone: 'invalid' },
    }).pickupContactPhone,
  );
  assert.ok(parcelErrors({ ...draft, parcelDirection: 'receive' }).service);
  assert.throws(() => parcelPayload({ ...draft, destinationPoint: undefined }));
});

test('route hints are whole seconds/meters and never include bulky geometry', () => {
  const payload = parcelPayload({
    ...draft,
    roadRoute: {
      distanceMeters: 8500.6,
      durationSeconds: 603.5,
      path: [draft.pickupPoint!, draft.destinationPoint!],
    },
  });
  assert.deepEqual(payload.roadRoute, {
    distanceMeters: 8501,
    durationSeconds: 604,
  });
});

test('server-generated request IDs and flat contacts are adapted for the UI', () => {
  const result = parseParcelJob(raw, customer);
  assert.equal(result.id, id);
  assert.deepEqual(result.pickupContact, {
    name: 'Alice',
    phone: '+250788123456',
  });
  assert.deepEqual(result.pickupPoint, draft.pickupPoint);
  assert.equal(result.notes, '');
  assert.equal(result.packaging, true);
  assert.equal(Object.hasOwn(result, 'pickupContactPhone'), false);
});

test('job responses reject another customer, legacy envelopes, invalid pins and IDs', () => {
  assert.throws(() => parseParcelJob(raw, driver));
  assert.throws(() => parseParcelJob({ success: true, data: raw }, customer));
  assert.throws(() =>
    parseParcelJob({ ...raw, pickupLatitude: NaN }, customer),
  );
  assert.throws(() => parseParcelJob({ ...raw, id: 'local-id' }, customer));
});

test('matching supports no drivers without making a fake offer', () => {
  const result = parseMatching(
    {
      ...matching,
      assignment: { ...matching.assignment, order: [], currentDriverId: null },
    },
    id,
  );
  assert.equal(result.assignment.currentDriverId, null);
  assert.deepEqual(result.offers, []);
});

test('matching keeps server amounts and validates ownership of the request ID', () => {
  const offer = {
    id,
    driverId: driver,
    by: 'driver',
    amount: 7300,
    status: 'pending',
    createdAt: raw.createdAt,
    expiresAt: null,
  };
  assert.equal(
    parseMatching({ ...matching, offers: [offer] }, id).offers[0].amount,
    7300,
  );
  assert.throws(() => parseMatching(matching, customer));
  assert.throws(() =>
    parseMatching({ ...matching, offers: [{ ...offer, amount: 0.5 }] }, id),
  );
  assert.throws(() => parseMatching({ ...matching, status: 'locked' }, id));
});

test('validation errors allow explicit correction; transport and server failures remain uncertain', () => {
  assert.equal(
    uncertainCreation(new AuthApiError(422, 'Invalid phone')),
    false,
  );
  assert.equal(
    uncertainCreation(new AuthApiError(403, 'Not a customer')),
    false,
  );
  assert.equal(uncertainCreation(new AuthApiError(500, 'Unavailable')), true);
  assert.equal(uncertainCreation(new Error('Connection lost')), true);
});

test('authenticated POST sends bearer credentials and parses raw parcel responses', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://example.test/api/delivery-requests');
    assert.equal(init?.method, 'POST');
    assert.equal(
      new Headers(init?.headers).get('Authorization'),
      'Bearer test-token',
    );
    assert.equal(JSON.parse(String(init?.body)).parcelDirection, 'send');
    assert.equal(init?.credentials, 'omit');
    return new Response(JSON.stringify(raw), { status: 201 });
  };
  try {
    assert.equal(
      parseParcelJob(
        await postAuthenticated(
          'https://example.test/api',
          'test-token',
          '/delivery-requests',
          parcelPayload(draft),
        ),
        customer,
      ).id,
      id,
    );
  } finally {
    globalThis.fetch = previous;
  }
});

test('parcel API preserves actionable validation messages and session status', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'pickup must be between 1 and 300 characters',
        },
      }),
      { status: 422 },
    );
  try {
    await assert.rejects(
      postAuthenticated(
        'https://example.test/api',
        'test-token',
        '/delivery-requests',
        {},
      ),
      (error: unknown) =>
        error instanceof AuthApiError &&
        error.status === 422 &&
        error.message.startsWith('pickup'),
    );
  } finally {
    globalThis.fetch = previous;
  }
});
