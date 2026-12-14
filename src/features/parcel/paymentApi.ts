import { AuthApiError } from '../auth/api';
import { normalizeRwandaPhone } from '../delivery/contact';
import type { PaymentMethod } from '../payments/payment';
import { isParcelId } from './api';

export type PaymentStatus =
  'none' | 'initiated' | 'pending' | 'succeeded' | 'failed' | 'cancelled';
export type ServerAttempt = {
  id: string;
  method: PaymentMethod;
  phone: string;
  amount: number;
  status: Exclude<PaymentStatus, 'none'>;
  createdAt: string;
  expiresAt: string | null;
  failureReason: string | null;
};
export type ServerPayment = {
  id: string;
  requestId: string;
  scope: 'delivery';
  amount: number;
  status: PaymentStatus;
  attempts: ServerAttempt[];
};
export type PaymentIntent = { previousAttemptIds: string[] };
export type PaymentSnapshot = {
  payment: ServerPayment | null;
  unconfirmed: boolean;
};
export type PaymentIO = {
  get: (path: `/${string}`, signal?: AbortSignal) => Promise<unknown>;
  post: (path: `/${string}`, body?: unknown) => Promise<unknown>;
  readIntent: () => Promise<PaymentIntent | null>;
  saveIntent: (intent: PaymentIntent) => Promise<void>;
  clearIntent: () => Promise<void>;
};

const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const date = (v: unknown): v is string =>
  typeof v === 'string' && Number.isFinite(Date.parse(v));
const money = (v: unknown): v is number =>
  Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 2147483647;
const statuses = [
  'none',
  'initiated',
  'pending',
  'succeeded',
  'failed',
  'cancelled',
];
export const paymentOpen = (status: PaymentStatus) =>
  status === 'initiated' || status === 'pending';

export function parsePayment(value: unknown, requestId: string): ServerPayment {
  const fail = () =>
    new Error(
      'The payment service returned an unexpected response. Refresh the payment status.',
    );
  if (
    !object(value) ||
    value.id !== requestId ||
    value.requestId !== requestId ||
    value.scope !== 'delivery' ||
    !money(value.amount) ||
    !statuses.includes(String(value.status)) ||
    !Array.isArray(value.attempts)
  )
    throw fail();
  const amount = value.amount;
  const attempts = value.attempts
    .map((a): ServerAttempt => {
      if (
        !object(a) ||
        !isParcelId(a.id) ||
        !['mtn_momo', 'airtel_money'].includes(String(a.method)) ||
        typeof a.phone !== 'string' ||
        !normalizeRwandaPhone(a.phone) ||
        a.amount !== amount ||
        !statuses.slice(1).includes(String(a.status)) ||
        !date(a.createdAt) ||
        (a.expiresAt != null && !date(a.expiresAt)) ||
        (a.failureReason != null && typeof a.failureReason !== 'string')
      )
        throw fail();
      return {
        id: a.id,
        method: a.method as PaymentMethod,
        phone: a.phone,
        amount,
        status: a.status as ServerAttempt['status'],
        createdAt: a.createdAt,
        expiresAt: (a.expiresAt as string | null) ?? null,
        failureReason: (a.failureReason as string | null) ?? null,
      };
    })
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  if (
    new Set(attempts.map((a) => a.id)).size !== attempts.length ||
    attempts.filter((a) => paymentOpen(a.status)).length > 1 ||
    attempts.filter((a) => a.status === 'succeeded').length > 1
  )
    throw fail();
  const latest = attempts.at(-1);
  if (attempts.some((a) => a.status === 'succeeded' && a !== latest))
    throw fail();
  if (
    value.status === 'succeeded' &&
    (!latest || latest.status !== 'succeeded')
  )
    throw fail();
  // POST currently returns the pre-update payment envelope (often "none")
  // alongside a pending attempt. Use the attempt for open/failure UI; require
  // both records to confirm success, which is written in the webhook transaction.
  const status =
    latest?.status === 'succeeded'
      ? value.status === 'succeeded'
        ? 'succeeded'
        : 'pending'
      : (latest?.status ?? (value.status as PaymentStatus));
  return {
    id: requestId,
    requestId,
    scope: 'delivery',
    amount,
    status,
    attempts,
  };
}

export function parsePaymentIntent(raw: string | null): PaymentIntent | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    value = null;
  }
  if (
    !object(value) ||
    !Array.isArray(value.previousAttemptIds) ||
    !value.previousAttemptIds.every(isParcelId)
  )
    throw new Error(
      'The saved payment check could not be read. Contact support before making another payment.',
    );
  return { previousAttemptIds: value.previousAttemptIds };
}

export function paymentInput(method: PaymentMethod, phone: string) {
  const normalised = normalizeRwandaPhone(phone);
  if (!['mtn_momo', 'airtel_money'].includes(method) || !normalised)
    throw new Error('Enter a valid Rwandan mobile number, like 0788 123 456.');
  return { method, phone: normalised };
}

export async function readParcelPayment(
  io: PaymentIO,
  requestId: string,
  signal?: AbortSignal,
): Promise<PaymentSnapshot> {
  const intent = await io.readIntent();
  let payment: ServerPayment | null;
  try {
    payment = parsePayment(
      await io.get(
        `/delivery-requests/${requestId}/payment?scope=delivery`,
        signal,
      ),
      requestId,
    );
  } catch (error) {
    if (error instanceof AuthApiError && error.status === 404) payment = null;
    else throw error;
  }
  if (
    intent &&
    payment?.attempts.some((a) => !intent.previousAttemptIds.includes(a.id))
  ) {
    await io.clearIntent();
    return { payment, unconfirmed: false };
  }
  return { payment, unconfirmed: intent !== null };
}

export async function startParcelPayment(
  io: PaymentIO,
  requestId: string,
  input: ReturnType<typeof paymentInput>,
): Promise<PaymentSnapshot> {
  const before = await readParcelPayment(io, requestId);
  if (before.unconfirmed)
    throw new Error(
      'A previous payment request is still unconfirmed. Refresh its status or contact support before trying again.',
    );
  if (
    before.payment &&
    (paymentOpen(before.payment.status) ||
      before.payment.status === 'succeeded')
  )
    return before;
  // Persist before POST: a restart or lost response must not submit another charge.
  const intent = {
    previousAttemptIds: before.payment?.attempts.map((a) => a.id) ?? [],
  };
  await io.saveIntent(intent);
  try {
    const payment = parsePayment(
      await io.post(`/delivery-requests/${requestId}/payments`, input),
      requestId,
    );
    if (
      !payment.attempts.some((a) => !intent.previousAttemptIds.includes(a.id))
    )
      throw new Error('The new payment attempt could not be confirmed.');
    await io.clearIntent();
    return { payment, unconfirmed: false };
  } catch (error) {
    try {
      const recovered = await readParcelPayment(io, requestId);
      if (!recovered.unconfirmed) return recovered;
    } catch {
      /* Leave the durable check in place; never replay a POST. */
    }
    // Definitive validation/auth/conflict rejections cannot have started an
    // attempt. Timeouts and server errors remain uncertain until GET finds it.
    if (
      error instanceof AuthApiError &&
      [400, 401, 403, 404, 409, 422, 429].includes(error.status)
    )
      await io.clearIntent();
    throw error;
  }
}

export async function cancelParcelPayment(
  io: PaymentIO,
  requestId: string,
  attemptId: string,
): Promise<PaymentSnapshot> {
  const before = await readParcelPayment(io, requestId);
  const attempt = before.payment?.attempts.at(-1);
  if (!attempt || attempt.id !== attemptId || !paymentOpen(attempt.status))
    return before;
  try {
    const payment = parsePayment(
      await io.post(`/payment-attempts/${attemptId}/cancel`),
      requestId,
    );
    return { payment, unconfirmed: before.unconfirmed };
  } catch (error) {
    const fresh = await readParcelPayment(io, requestId);
    if (fresh.payment && !paymentOpen(fresh.payment.status)) return fresh;
    throw error;
  }
}
