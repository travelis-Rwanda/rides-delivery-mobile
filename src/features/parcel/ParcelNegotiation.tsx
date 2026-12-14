import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { Button, Field, Notice } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { formatMoney } from '../delivery/services';
import type { ParcelJob, ParcelMatching } from './api';
import { counterAmount, customerOfferState } from './negotiation';
import { useParcelMatching } from './queries';
import { useParcelResponse } from './useParcelResponse';

function CounterForm({
  minimum,
  remaining,
  busy,
  disabled,
  send,
}: {
  minimum: number;
  remaining: number;
  busy: boolean;
  disabled: boolean;
  send: (amount: number) => void;
}) {
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  function submit() {
    if (disabled || busy) return;
    try {
      const value = counterAmount(amount, minimum);
      setError('');
      Keyboard.dismiss();
      send(value);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }
  return (
    <View className="gap-3 border-t border-border pt-4">
      <Text className="text-sm font-medium text-foreground">
        Make a counteroffer
      </Text>
      <Text className="text-xs leading-5 text-muted-foreground">
        {remaining} of 3 counteroffers remaining with this driver.
      </Text>
      <Field
        outlined
        label="Your counteroffer (RWF)"
        placeholder={`At least ${minimum.toLocaleString('en-US')}`}
        keyboardType="number-pad"
        maxLength={20}
        editable={!busy}
        value={amount}
        error={error}
        onChangeText={(value) => {
          setAmount(value);
          setError('');
        }}
        onSubmitEditing={submit}
        returnKeyType="send"
      />
      <Button
        label="Send counteroffer"
        secondary
        loading={busy}
        disabled={disabled}
        onPress={submit}
        icon="arrow"
      />
    </View>
  );
}

export function ParcelNegotiation({ request }: { request: ParcelJob }) {
  const { search, start } = useParcelMatching(request.id, true);
  const { respond, submit, busy, barrier } = useParcelResponse(
    request.id,
    search.data,
  );
  const [accepting, setAccepting] = useState<{
    id: string;
    amount: number;
  } | null>(null);
  const [, tick] = useState(0);
  const [historyLimit, setHistoryLimit] = useState(12);
  const offerState = search.data ? customerOfferState(search.data) : null;
  const expiry = offerState?.offer?.expiresAt;
  const expiredOfferId = offerState?.expired ? offerState.offer?.id : undefined;
  const { refetch: refetchMatching } = search;
  const expiryRefresh = useRef<string | null>(null);
  useEffect(() => {
    if (!expiry) return;
    const interval = setInterval(() => tick((value) => value + 1), 1000);
    return () => clearInterval(interval);
  }, [expiry]);
  useEffect(() => {
    if (expiredOfferId && expiryRefresh.current !== expiredOfferId) {
      expiryRefresh.current = expiredOfferId;
      void refetchMatching();
    }
  }, [expiredOfferId, refetchMatching]);
  const changed =
    accepting &&
    (!offerState?.canAccept || accepting.id !== offerState.offer?.id);
  const disabled = busy || search.isFetching || search.isError || !!barrier;
  const data = search.data;
  return (
    <View className="gap-4 rounded-[22px] border border-border bg-card p-5">
      {!data ? (
        search.isPending ? (
          <>
            <ActivityIndicator />
            <Text className="text-xs text-muted-foreground">
              Checking driver search…
            </Text>
          </>
        ) : search.isError ? (
          <>
            <Text
              accessibilityRole="alert"
              className="text-sm text-destructive"
            >
              {search.error.message}
            </Text>
            <Button
              label="Reload driver search"
              loading={search.isFetching}
              onPress={() => void search.refetch()}
            />
          </>
        ) : (
          <>
            <Text
              accessibilityRole="header"
              className="text-lg font-medium text-foreground"
            >
              Find your driver
            </Text>
            <Text className="text-xs leading-5 text-muted-foreground">
              We’ll check available drivers who can carry your parcel and return
              their opening offer.
            </Text>
            {start.isError && (
              <Text
                accessibilityRole="alert"
                className="text-sm text-destructive"
              >
                {start.error.message}
              </Text>
            )}
            <Button
              label="Find a driver"
              loading={start.isPending}
              disabled={search.isFetching}
              onPress={() => {
                Keyboard.dismiss();
                if (!start.isPending) start.mutate();
              }}
            />
          </>
        )
      ) : (
        <>
          <Text
            accessibilityRole="header"
            className="text-xl font-medium text-foreground"
          >
            {data.status === 'locked'
              ? 'Fare agreed'
              : data.assignment.currentDriverId
                ? 'Driver found'
                : 'No driver available'}
          </Text>
          {search.isError && (
            <Text
              accessibilityRole="alert"
              className="text-xs leading-5 text-destructive"
            >
              Couldn’t refresh the negotiation. Reload the status before
              responding.
            </Text>
          )}
          {respond.isError && (
            <Text
              accessibilityRole="alert"
              className="text-xs leading-5 text-destructive"
            >
              {respond.error.message}
            </Text>
          )}
          {!!barrier && <Notice warning>{barrier.message}</Notice>}
          {data.status === 'locked' ? (
            <>
              <Text
                accessibilityLiveRegion="polite"
                className="text-[24px] font-medium text-primary"
              >
                Agreed fare · {formatMoney(data.lockedFare!)}
              </Text>
              <Text className="text-xs leading-5 text-muted-foreground">
                Your delivery fare is locked. Accepting an offer does not charge
                your account.
                {request.packaging
                  ? ' Packaging fees are separate from this agreed fare.'
                  : ''}
              </Text>
              <Button
                label="Continue to payment"
                onPress={() =>
                  router.push({
                    pathname: '/parcel/payment/[id]',
                    params: { id: request.id },
                  })
                }
              />
            </>
          ) : !data.assignment.currentDriverId ? (
            <Text className="text-xs leading-5 text-muted-foreground">
              No eligible driver is available for this request. Your request is
              saved. Contact support if you need help arranging delivery.
            </Text>
          ) : (
            <>
              <Text className="text-xs leading-5 text-muted-foreground">
                {data.assignment.basis === 'nearest'
                  ? 'Matched by distance for your urgent request.'
                  : 'Matched by the lowest eligible opening offer.'}
                {data.assignment.triedDriverIds.length
                  ? ' The server has moved your request to another driver.'
                  : ''}
              </Text>
              <Text className="text-xs text-muted-foreground">
                Minimum delivery fare · {formatMoney(data.minimumFare)}
              </Text>
              {offerState?.offer?.by === 'driver' ? (
                <>
                  <Text className="text-[24px] font-medium text-primary">
                    Driver offer · {formatMoney(offerState.offer.amount)}
                  </Text>
                  <Text className="text-xs leading-5 text-muted-foreground">
                    Accepting locks this delivery fare. Payment happens
                    separately.
                    {request.packaging ? ' Packaging fees are additional.' : ''}
                  </Text>
                  {offerState.expired ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      className="text-xs text-muted-foreground"
                    >
                      This offer has expired. Refreshing the server status…
                    </Text>
                  ) : (
                    <>
                      <Button
                        label={`Accept offer · ${formatMoney(offerState.offer.amount)}`}
                        disabled={disabled}
                        loading={busy && respond.variables?.kind === 'accept'}
                        onPress={() => {
                          Keyboard.dismiss();
                          respond.reset();
                          setAccepting({
                            id: offerState.offer!.id,
                            amount: offerState.offer!.amount,
                          });
                        }}
                        icon="check"
                      />
                      {offerState.canCounter ? (
                        <CounterForm
                          key={offerState.offer.id}
                          minimum={data.minimumFare}
                          remaining={offerState.remaining}
                          busy={busy && respond.variables?.kind === 'counter'}
                          disabled={disabled}
                          send={(amount) =>
                            submit({
                              kind: 'counter',
                              offerId: offerState.offer!.id,
                              amount,
                            })
                          }
                        />
                      ) : (
                        <Text className="text-xs leading-5 text-muted-foreground">
                          You’ve used all three counteroffers with this driver.
                          You can still accept their open offer.
                        </Text>
                      )}
                    </>
                  )}
                </>
              ) : offerState?.offer?.by === 'customer' ? (
                <View className="gap-2 rounded-2xl bg-secondary p-4">
                  <Text className="text-sm font-medium text-primary">
                    Your offer · {formatMoney(offerState.offer.amount)}
                  </Text>
                  <Text
                    accessibilityLiveRegion="polite"
                    className="text-xs leading-5 text-muted-foreground"
                  >
                    {offerState.expired
                      ? 'Response time elapsed. Checking the server for the next driver…'
                      : offerState.secondsLeft !== null
                        ? `Waiting for the driver · ${offerState.secondsLeft}s remaining`
                        : 'Final offer sent. The driver must accept or decline; this offer has no countdown.'}
                  </Text>
                  {!!offerState.offer.carriedFrom && (
                    <Text className="text-xs leading-5 text-muted-foreground">
                      The server carried your offer to the next eligible driver.
                    </Text>
                  )}
                </View>
              ) : (
                <Text className="text-xs leading-5 text-muted-foreground">
                  Waiting for the assigned driver’s offer.
                </Text>
              )}
              <Text className="text-[11px] text-muted-foreground">
                Offers used · You {data.messageCounts.customer}/3 · Driver{' '}
                {data.messageCounts.driver}/3
              </Text>
            </>
          )}
          <OfferHistory negotiation={data} limit={historyLimit} />
          {data.offers.length > historyLimit && (
            <Button
              label="Show earlier offers"
              secondary
              onPress={() => setHistoryLimit((limit) => limit + 12)}
              icon={null}
            />
          )}
          <Button
            label="Refresh driver status"
            secondary
            loading={search.isFetching}
            disabled={busy}
            onPress={() => void search.refetch()}
            icon={null}
          />
        </>
      )}
      {!!accepting && (
        <Modal
          visible
          transparent
          animationType="fade"
          accessibilityLabel="Accept driver offer"
          onRequestClose={() => {
            if (!busy) setAccepting(null);
          }}
        >
          <View className="flex-1 bg-black/70">
            <ScrollView
              bounces={false}
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: 'center',
                padding: 24,
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss offer confirmation"
                disabled={busy}
                className="absolute inset-0"
                onPress={() => setAccepting(null)}
              />
              <View
                accessibilityViewIsModal
                className="mx-auto w-full max-w-md gap-5 rounded-[26px] border border-border bg-card p-6"
              >
                <Text
                  accessibilityRole="header"
                  className="text-[23px] font-medium text-foreground"
                >
                  Accept this offer?
                </Text>
                <Text className="text-[28px] font-medium text-primary">
                  {formatMoney(accepting.amount)}
                </Text>
                <Text className="text-xs leading-5 text-muted-foreground">
                  This locks the delivery fare with the driver. It does not make
                  a payment.
                  {request.packaging ? ' Packaging fees are separate.' : ''}
                </Text>
                {!!changed && (
                  <Text
                    accessibilityRole="alert"
                    className="text-xs leading-5 text-destructive"
                  >
                    The offer has changed. Close this dialog and review the
                    latest status.
                  </Text>
                )}
                {respond.isError && (
                  <Text
                    accessibilityRole="alert"
                    className="text-xs leading-5 text-destructive"
                  >
                    {respond.error.message}
                  </Text>
                )}
                <Button
                  label="Confirm acceptance"
                  loading={busy}
                  disabled={!!changed || search.isError || !!barrier}
                  onPress={() => {
                    if (!busy)
                      submit({ kind: 'accept', offerId: accepting.id }, () => {
                        setAccepting(null);
                        router.push({
                          pathname: '/parcel/payment/[id]',
                          params: { id: request.id },
                        });
                      });
                  }}
                  icon="check"
                />
                <Button
                  label="Keep negotiating"
                  secondary
                  disabled={busy}
                  onPress={() => setAccepting(null)}
                  icon={null}
                />
              </View>
            </ScrollView>
          </View>
        </Modal>
      )}
    </View>
  );
}

function OfferHistory({
  negotiation,
  limit,
}: {
  negotiation: ParcelMatching;
  limit: number;
}) {
  if (!negotiation.offers.length) return null;
  return (
    <View className="gap-3 border-t border-border pt-4">
      <Text
        accessibilityRole="header"
        className="text-sm font-medium text-foreground"
      >
        Offer history
      </Text>
      {negotiation.offers.slice(-limit).map((offer) => (
        <View
          key={offer.id}
          className={`gap-1 rounded-[14px] p-3 ${offer.by === 'customer' ? 'ml-5 bg-secondary' : 'mr-5 bg-background'}`}
        >
          <View className="flex-row items-center justify-between gap-2">
            <Text className="text-[11px] text-muted-foreground">
              {offer.by === 'customer'
                ? 'You'
                : offer.driverId === negotiation.assignment.currentDriverId
                  ? 'Driver'
                  : 'Previous driver'}
            </Text>
            <Text className="text-[10px] capitalize text-muted-foreground">
              {offer.status === 'countered' ? 'Replied' : offer.status}
            </Text>
          </View>
          <Text className="text-sm font-medium text-foreground">
            {formatMoney(offer.amount)}
          </Text>
          {!!offer.carriedFrom && (
            <Text className="text-[10px] text-muted-foreground">
              Carried to the next driver
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}
