import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { methodLabels } from '../payments/payment';
import { useTripAction, parcelTripKey } from './activityQueries';
import { parsePayment, type ServerPayment } from './paymentApi';
import { parcelPaymentKey } from './useParcelPayment';
import { tripLabels, type ParcelTrip, type TripAction } from './tripApi';

export function ParcelJourney({
  trip,
  stale,
}: {
  trip: ParcelTrip;
  stale: boolean;
}) {
  const { action, submit, busy } = useTripAction(trip.requestId);
  const [intent, setIntent] = useState<TripAction | null>(null);
  const [stars, setStars] = useState(0);
  const [review, setReview] = useState('');
  return (
    <View className="gap-5">
      <View className="gap-4 rounded-[24px] border border-primary/30 bg-card p-5">
        <Text className="text-[10px] font-medium tracking-[2px] text-primary">
          {trip.status === 'completed' ? 'COMPLETED DELIVERY' : 'YOUR DELIVERY'}
        </Text>
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          className="text-[26px] font-medium leading-9 text-foreground"
        >
          {tripLabels[trip.status]}
        </Text>
        <Text className="text-xs leading-5 text-muted-foreground">
          {trip.status === 'booked'
            ? 'Your payment is confirmed and your driver is booked.'
            : trip.status === 'on-the-way'
              ? 'Your driver is travelling to the pickup location.'
              : trip.status === 'in-transit'
                ? 'Your driver has collected the parcel and is on the way to its destination.'
                : trip.status === 'delivered'
                  ? 'Your driver has marked the parcel delivered. Check the delivery details before confirming completion.'
                  : 'Your parcel delivery is complete. Thank you for choosing Rides.'}
        </Text>
        <View className="gap-2 border-t border-border pt-4">
          <DetailRow label="Delivery total" value={formatMoney(trip.total)} />
          <DetailRow label="Agreed fare" value={formatMoney(trip.negotiated)} />
          {trip.tip > 0 && (
            <DetailRow label="Tip paid" value={formatMoney(trip.tip)} />
          )}
        </View>
      </View>
      <View className="gap-5 rounded-[22px] border border-border bg-card p-5">
        <Text className="text-base font-medium text-foreground">
          Delivery timeline
        </Text>
        {trip.history.map((event, index) => (
          <View key={event.status} className="flex-row gap-4">
            <View
              className={`mt-1 h-3 w-3 rounded-full ${index === trip.history.length - 1 ? 'bg-primary' : 'bg-muted-foreground/40'}`}
            />
            <View className="flex-1 gap-1">
              <Text className="text-sm font-medium text-foreground">
                {tripLabels[event.status]}
              </Text>
              <Text className="text-[11px] leading-5 text-muted-foreground">
                {new Date(event.at).toLocaleString()}
              </Text>
            </View>
          </View>
        ))}
        {!!trip.pickupConfirmedAt && (
          <Text className="text-xs leading-5 text-muted-foreground">
            Pickup confirmed by you ·{' '}
            {new Date(trip.pickupConfirmedAt).toLocaleString()}
          </Text>
        )}
        <DetailRow label="Assigned driver reference" value={trip.driverId} />
      </View>
      {trip.proofPhoto && <ProofPhoto trip={trip} />}
      {trip.status === 'in-transit' && !trip.pickupConfirmedAt && (
        <Button
          label="Confirm parcel pickup"
          disabled={busy || stale}
          onPress={() => {
            action.reset();
            setIntent({ kind: 'pickup' });
          }}
        />
      )}
      {trip.status === 'delivered' && (
        <Button
          label="Confirm delivery complete"
          disabled={busy || stale}
          onPress={() => {
            action.reset();
            setIntent({ kind: 'complete' });
          }}
          icon="check"
        />
      )}
      {trip.status === 'completed' && (
        <View className="gap-4 rounded-[22px] border border-border bg-card p-5">
          <Text className="text-base font-medium text-foreground">
            {trip.rating ? 'Your driver rating' : 'How was your delivery?'}
          </Text>
          {trip.rating ? (
            <>
              <Text className="text-lg font-medium text-primary">
                {trip.rating.stars} / 5 stars
              </Text>
              {!!trip.rating.review && (
                <Text className="text-sm leading-6 text-foreground">
                  {trip.rating.review}
                </Text>
              )}
              <Text className="text-xs text-muted-foreground">
                {new Date(trip.rating.at).toLocaleString()}
              </Text>
            </>
          ) : (
            <>
              <View className="flex-row gap-2">
                {[1, 2, 3, 4, 5].map((value) => (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityLabel={`${value} ${value === 1 ? 'star' : 'stars'}`}
                    accessibilityState={{
                      checked: value === stars,
                      disabled: busy,
                    }}
                    disabled={busy}
                    onPress={() => setStars(value)}
                    className={`min-h-12 flex-1 items-center justify-center rounded-xl border ${value <= stars ? 'border-primary bg-primary/10' : 'border-border'}`}
                  >
                    <Text
                      className={`text-lg ${value <= stars ? 'text-primary' : 'text-muted-foreground'}`}
                    >
                      ★
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Field
                outlined
                label="Review (optional)"
                placeholder="Tell us about your delivery"
                multiline
                maxLength={500}
                editable={!busy}
                value={review}
                onChangeText={setReview}
              />
              <Button
                label="Submit rating"
                disabled={busy || stale || stars === 0}
                loading={busy && action.variables?.kind === 'rate'}
                onPress={() => {
                  action.reset();
                  setIntent({ kind: 'rate', stars, review });
                }}
                icon="check"
              />
            </>
          )}
        </View>
      )}
      {action.isError && (
        <Notice warning>
          {action.error.message} Refresh the delivery status before trying
          again.
        </Notice>
      )}
      {intent && (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!busy) setIntent(null);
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
                  {intent.kind === 'pickup'
                    ? 'Confirm parcel pickup?'
                    : intent.kind === 'complete'
                      ? 'Confirm delivery complete?'
                      : 'Submit your rating?'}
                </Text>
                <Text className="text-sm leading-6 text-muted-foreground">
                  {intent.kind === 'pickup'
                    ? 'Confirm that the driver has collected your parcel.'
                    : intent.kind === 'complete'
                      ? 'Only confirm once the recipient has received the parcel. This completes the delivery.'
                      : `Your rating is ${intent.stars} out of 5 stars. You can submit one rating for this delivery.`}
                </Text>
                {action.isError && (
                  <Text
                    accessibilityRole="alert"
                    className="text-xs text-destructive"
                  >
                    {action.error.message}
                  </Text>
                )}
                <Button
                  label={
                    intent.kind === 'pickup'
                      ? 'Yes, parcel collected'
                      : intent.kind === 'complete'
                        ? 'Yes, delivery complete'
                        : 'Confirm rating'
                  }
                  loading={busy}
                  disabled={stale}
                  onPress={() => submit(intent, () => setIntent(null))}
                  icon="check"
                />
                <Button
                  secondary
                  label="Not now"
                  disabled={busy}
                  icon={null}
                  onPress={() => setIntent(null)}
                />
              </View>
            </ScrollView>
          </View>
        </Modal>
      )}
    </View>
  );
}

export function ParcelPaymentSummary({
  requestId,
  hasTrip,
}: {
  requestId: string;
  hasTrip: boolean;
}) {
  const { state, get } = useAuth();
  const session = state.status === 'signedIn' ? state.sessionId : undefined;
  // Keep the same payment cache shape as the payment screen, including the
  // durable uncertainty check which only that screen may reconcile.
  const payment = useQuery({
    queryKey: [...parcelPaymentKey(session, requestId), 'summary'],
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      try {
        return parsePayment(
          await get(
            `/delivery-requests/${requestId}/payment?scope=delivery`,
            signal,
          ),
          requestId,
        );
      } catch (error) {
        if (error instanceof AuthApiError && error.status === 404) return null;
        throw error;
      }
    },
    refetchInterval: (q) =>
      q.state.data?.status === 'succeeded' ? false : 5000,
  });
  const data = payment.data;
  const attempt = data?.attempts.at(-1);
  const labels: Record<ServerPayment['status'], string> = {
    none: 'Not started',
    initiated: 'Request started',
    pending: 'Awaiting confirmation',
    succeeded: 'Payment confirmed',
    failed: 'Payment failed',
    cancelled: 'Payment cancelled',
  };
  return (
    <View className="gap-4 rounded-[22px] border border-border bg-card p-5">
      <Text className="text-base font-medium text-foreground">
        Payment & receipt
      </Text>
      {payment.isPending ? (
        <ActivityIndicator accessibilityLabel="Loading payment receipt" />
      ) : payment.isError ? (
        <Notice warning>{payment.error.message}</Notice>
      ) : data ? (
        <>
          <Text
            accessibilityLiveRegion="polite"
            className="text-lg font-medium text-primary"
          >
            {labels[data.status]}
          </Text>
          <DetailRow label="Total" value={formatMoney(data.amount)} />
          {attempt && (
            <>
              <DetailRow label="Method" value={methodLabels[attempt.method]} />
              <DetailRow label="Phone" value={formatPhone(attempt.phone)} />
              <DetailRow label="Payment reference" value={attempt.id} />
            </>
          )}
        </>
      ) : (
        <Text className="text-xs leading-5 text-muted-foreground">
          {hasTrip
            ? 'The payment receipt is currently unavailable. Refresh to check again.'
            : 'No payment has been started for this request.'}
        </Text>
      )}
      <Button
        secondary
        label={
          data?.status === 'succeeded' ? 'View payment details' : 'Open payment'
        }
        icon={null}
        onPress={() =>
          router.push({
            pathname: '/parcel/payment/[id]',
            params: { id: requestId },
          })
        }
      />
      {payment.isError && (
        <Button
          secondary
          label="Reload receipt"
          loading={payment.isFetching}
          icon={null}
          onPress={() => void payment.refetch()}
        />
      )}
    </View>
  );
}

export function ProofPhoto({ trip }: { trip: ParcelTrip }) {
  const { state, getProofPhoto } = useAuth();
  const session = state.status === 'signedIn' ? state.sessionId : undefined;
  const [open, setOpen] = useState(false),
    [decodeError, setDecodeError] = useState(false);
  const photo = useQuery({
    queryKey: [
      ...parcelTripKey(session, trip.requestId),
      'proof-photo',
      trip.proofPhoto,
    ],
    enabled: open,
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: ({ signal }) => getProofPhoto(trip.requestId, signal),
  });
  return (
    <View className="gap-3">
      <Button
        secondary
        label="View proof of delivery"
        icon="image"
        onPress={() => {
          setDecodeError(false);
          setOpen(true);
        }}
      />
      {open && (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={() => setOpen(false)}
        >
          <View className="flex-1 bg-black/80">
            <ScrollView
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: 'center',
                padding: 20,
              }}
            >
              <View
                accessibilityViewIsModal
                className="mx-auto w-full max-w-2xl gap-4 rounded-[24px] bg-card p-5"
              >
                <Text
                  accessibilityRole="header"
                  className="text-xl font-medium text-foreground"
                >
                  Proof of delivery
                </Text>
                {photo.isPending ? (
                  <ActivityIndicator accessibilityLabel="Loading proof photo" />
                ) : photo.isError || decodeError ? (
                  <>
                    <Notice warning>
                      {photo.error?.message ??
                        'This device could not display the proof photo format.'}
                    </Notice>
                    <Button
                      secondary
                      label="Retry proof photo"
                      icon={null}
                      onPress={() => {
                        setDecodeError(false);
                        void photo.refetch();
                      }}
                    />
                  </>
                ) : (
                  <Image
                    source={{ uri: photo.data }}
                    accessibilityLabel="Driver’s proof of delivery photo"
                    resizeMode="contain"
                    style={{ width: '100%', height: 360, borderRadius: 14 }}
                    onError={() => setDecodeError(true)}
                  />
                )}
                <Button
                  secondary
                  label="Close photo"
                  icon={null}
                  onPress={() => setOpen(false)}
                />
              </View>
            </ScrollView>
          </View>
        </Modal>
      )}
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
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
