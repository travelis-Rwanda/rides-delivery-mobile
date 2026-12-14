import { useQuery } from '@tanstack/react-query';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { Button, Field, Notice } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { AuthApiError } from '../auth/api';
import { useAuth } from '../auth/AuthProvider';
import { formatPhone } from '../delivery/contact';
import { formatMoney } from '../delivery/services';
import { methodLabels, type PaymentMethod } from '../payments/payment';
import { formatCountdown } from '../payments/view';
import { packagingConfig } from '../pricing/packaging';
import { pricingConfig } from '../pricing/config';
import { useNow } from '../../hooks/useNow';
import type { ParcelJob, ParcelMatching } from './api';
import { parcelKey } from './ParcelProvider';
import { paymentInput, paymentOpen } from './paymentApi';
import { useParcelPayment } from './useParcelPayment';

const methods: PaymentMethod[] = ['mtn_momo', 'airtel_money'];
const tripStatuses = {
  booked: 'Driver booked',
  'on-the-way': 'Driver on the way',
  'in-transit': 'Parcel in transit',
  delivered: 'Parcel delivered',
  completed: 'Delivery completed',
};

export function ParcelPayment({
  request,
  matching,
}: {
  request: ParcelJob;
  matching: ParcelMatching;
}) {
  const { state, get } = useAuth();
  const { payment: query, write, submit, busy } = useParcelPayment(request.id);
  const [method, setMethod] = useState<PaymentMethod>('mtn_momo');
  const [phone, setPhone] = useState(
    state.status === 'signedIn' ? state.account.phoneNumber : '',
  );
  const [inputError, setInputError] = useState('');
  const [cancelId, setCancelId] = useState<string | null>(null);
  const payment = query.data?.payment;
  const attempt = payment?.attempts.at(-1);
  const pending = !!payment && paymentOpen(payment.status);
  const paid = payment?.status === 'succeeded';
  const blocked = query.data?.unconfirmed;
  const now = useNow(pending);
  const seconds = attempt?.expiresAt
    ? Math.max(0, Math.ceil((Date.parse(attempt.expiresAt) - now) / 1000))
    : null;
  const packageFee = request.packaging ? packagingConfig.fee[request.size] : 0;
  const packageTax = Math.round(packageFee * pricingConfig.tax.rate);
  const estimatedTotal = matching.lockedFare! + packageFee + packageTax;
  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );
  useEffect(() => {
    const listener = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refetch();
    });
    return () => listener.remove();
  }, [refetch]);
  const sessionId = state.status === 'signedIn' ? state.sessionId : undefined;
  const trip = useQuery({
    queryKey: [...parcelKey(sessionId), 'paid-trip', request.id],
    enabled: paid,
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        const data = await get(`/trips/${request.id}`, signal);
        if (
          !data ||
          typeof data !== 'object' ||
          !('requestId' in data) ||
          data.requestId !== request.id ||
          !('status' in data) ||
          typeof data.status !== 'string' ||
          !(data.status in tripStatuses)
        )
          throw new Error('The trip status could not be verified.');
        return tripStatuses[data.status as keyof typeof tripStatuses];
      } catch (error) {
        if (error instanceof AuthApiError && error.status === 404) return null;
        throw error;
      }
    },
    refetchInterval: (q) => (q.state.data === null ? 5000 : false),
  });
  function pay() {
    try {
      paymentInput(method, phone);
      setInputError('');
      Keyboard.dismiss();
      submit({ kind: 'pay', method, phone });
    } catch (error) {
      setInputError((error as Error).message);
    }
  }
  return (
    <View className="gap-5 pb-3">
      <View className="gap-2">
        <Text className="text-[10px] font-medium tracking-[2px] text-primary">
          MOBILE MONEY
        </Text>
        <Text
          accessibilityRole="header"
          className="text-[30px] font-medium leading-10 tracking-[-1px] text-foreground"
        >
          {paid
            ? 'Payment confirmed.'
            : pending
              ? 'Check your phone.'
              : blocked
                ? 'Checking your payment.'
                : 'One last step.'}
        </Text>
        <Text className="text-xs leading-5 text-muted-foreground">
          {paid
            ? 'Your payment is confirmed. Keep the reference below for your records.'
            : 'Your delivery fare is agreed. Complete payment to book your driver.'}
        </Text>
      </View>
      <View className="gap-4 rounded-[24px] border border-border bg-card p-5">
        <Text className="text-xs text-muted-foreground">
          {payment
            ? 'Payment total'
            : request.packaging
              ? 'Estimated total'
              : 'Agreed total'}
        </Text>
        <Text className="text-[32px] font-medium tracking-[-1px] text-foreground">
          {formatMoney(payment?.amount ?? estimatedTotal)}
        </Text>
        <View className="gap-3 border-t border-border pt-4">
          <Row
            label="Agreed delivery fare"
            value={formatMoney(matching.lockedFare!)}
          />
          {request.packaging && !payment && (
            <Row
              label="Packaging + tax (estimate)"
              value={formatMoney(packageFee + packageTax)}
            />
          )}
          {request.packaging && payment && (
            <Row
              label="Additional fees included"
              value={formatMoney(payment.amount - matching.lockedFare!)}
            />
          )}
          {!request.packaging && (
            <Text className="text-xs text-muted-foreground">
              Service fee and tax are included in your agreed fare.
            </Text>
          )}
        </View>
        {request.packaging && !payment && (
          <Text className="text-xs leading-5 text-muted-foreground">
            Packaging is added to your agreed fare. Review the final total on
            your phone before approving.
          </Text>
        )}
      </View>
      {query.isPending && (
        <ActivityIndicator accessibilityLabel="Checking payment status" />
      )}
      {query.isError && (
        <Notice warning>
          {query.error.message} Payment status could not be verified. Refresh
          before sending another request.
        </Notice>
      )}
      {blocked && (
        <Notice warning>
          We haven’t confirmed the outcome of your last payment request. We’ll
          keep checking. Don’t send another payment; contact support with your
          request reference if this continues.
        </Notice>
      )}
      {pending && attempt && (
        <View
          accessibilityLiveRegion="polite"
          className="gap-4 rounded-[24px] border border-primary/30 bg-card p-5"
        >
          <Text className="text-lg font-medium text-foreground">
            Waiting for payment confirmation
          </Text>
          <Text className="text-sm leading-6 text-muted-foreground">
            A request for {formatMoney(payment.amount)} is awaiting confirmation
            for {formatPhone(attempt.phone)} on {methodLabels[attempt.method]}.
            If a prompt appears, approve it on your phone. Never share your PIN.
          </Text>
          {seconds !== null && (
            <Text className="text-xs font-medium text-primary">
              {seconds > 0
                ? `Request expires in ${formatCountdown(seconds)}`
                : 'Checking the final payment status…'}
            </Text>
          )}
          <Button
            label="Cancel payment request"
            secondary
            icon={null}
            disabled={busy || query.isError}
            onPress={() => setCancelId(attempt.id)}
          />
        </View>
      )}
      {paid && attempt && (
        <View
          accessibilityLiveRegion="polite"
          className="gap-4 rounded-[24px] bg-success-muted p-5"
        >
          <Text className="text-lg font-medium text-foreground">
            Payment received
          </Text>
          <Row label="Method" value={methodLabels[attempt.method]} />
          <Row label="Phone" value={formatPhone(attempt.phone)} />
          <Row label="Payment reference" value={attempt.id} />
          <Text className="text-xs leading-5 text-muted-foreground">
            {trip.data ??
              (trip.isError
                ? 'Your payment is confirmed. Refresh to check the driver booking.'
                : 'Checking your driver booking…')}
          </Text>
        </View>
      )}
      {payment?.status === 'failed' && (
        <Notice warning>
          {attempt?.failureReason ?? 'The payment request failed.'} Check your
          Mobile Money account before retrying if a debit appears there.
        </Notice>
      )}
      {payment?.status === 'cancelled' && (
        <Notice>
          The payment request was cancelled. You can use another number or send
          a new request.
        </Notice>
      )}
      {!paid && !pending && !blocked && !query.isPending && !query.isError && (
        <View className="gap-5">
          <View className="gap-3">
            <Text className="text-sm font-medium text-foreground">
              Choose how to pay
            </Text>
            {methods.map((entry) => (
              <Pressable
                key={entry}
                accessibilityRole="radio"
                accessibilityState={{
                  checked: entry === method,
                  disabled: busy,
                }}
                disabled={busy}
                onPress={() => {
                  setMethod(entry);
                  write.reset();
                }}
                className={`min-h-16 flex-row items-center justify-between gap-3 rounded-[18px] border p-4 ${entry === method ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}
              >
                <Text className="text-sm font-medium text-foreground">
                  {methodLabels[entry]}
                </Text>
                <Text className="text-lg text-primary">
                  {entry === method ? '●' : '○'}
                </Text>
              </Pressable>
            ))}
          </View>
          <Field
            outlined
            label="Mobile Money phone number"
            placeholder="0788 123 456"
            value={phone}
            keyboardType="phone-pad"
            autoComplete="tel"
            maxLength={20}
            editable={!busy}
            error={inputError}
            onChangeText={(value) => {
              setPhone(value);
              setInputError('');
              write.reset();
            }}
          />
          <Text className="text-xs leading-5 text-muted-foreground">
            Approve the payment on your phone using your Mobile Money PIN. We
            never ask for your PIN in the app.
          </Text>
          <Button
            label={payment ? 'Try payment again' : 'Send payment request'}
            loading={busy}
            disabled={query.isFetching}
            onPress={pay}
          />
        </View>
      )}
      {write.isError && (
        <Text
          accessibilityRole="alert"
          className="text-xs leading-5 text-destructive"
        >
          {write.error.message}
        </Text>
      )}
      <View className="gap-3">
        <Button
          label="Refresh payment status"
          secondary
          loading={query.isFetching || (paid && trip.isFetching)}
          disabled={busy}
          icon={null}
          onPress={() => {
            void query.refetch();
            if (paid) void trip.refetch();
          }}
        />
        <Button
          label="Back to parcel request"
          secondary
          icon={null}
          disabled={busy}
          onPress={() =>
            router.replace({
              pathname: '/parcel/[id]',
              params: { id: request.id },
            })
          }
        />
        <Text
          selectable
          className="text-[10px] leading-5 text-muted-foreground"
        >
          Request reference · {request.id}
        </Text>
      </View>
      {cancelId && (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!busy) setCancelId(null);
          }}
        >
          <View className="flex-1 bg-black/70">
            <ScrollView
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: 'center',
                padding: 24,
              }}
            >
              <View
                accessibilityViewIsModal
                className="mx-auto w-full max-w-md gap-5 rounded-[26px] border border-border bg-card p-6"
              >
                <Text
                  accessibilityRole="header"
                  className="text-[23px] font-medium text-foreground"
                >
                  Cancel this payment request?
                </Text>
                <Text className="text-sm leading-6 text-muted-foreground">
                  Your parcel request and agreed fare will stay saved. We’ll
                  check whether this payment can still be cancelled.
                </Text>
                {write.isError && (
                  <Text
                    accessibilityRole="alert"
                    className="text-xs text-destructive"
                  >
                    {write.error.message}
                  </Text>
                )}
                <Button
                  danger
                  label="Cancel payment request"
                  loading={busy}
                  icon={null}
                  onPress={() =>
                    submit({ kind: 'cancel', attemptId: cancelId }, () =>
                      setCancelId(null),
                    )
                  }
                />
                <Button
                  secondary
                  label="Keep waiting"
                  disabled={busy}
                  icon={null}
                  onPress={() => setCancelId(null)}
                />
              </View>
            </ScrollView>
          </View>
        </Modal>
      )}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-4">
      <Text className="flex-1 text-xs leading-5 text-muted-foreground">
        {label}
      </Text>
      <Text
        selectable
        className="flex-1 text-right text-xs leading-5 text-foreground"
      >
        {value}
      </Text>
    </View>
  );
}
