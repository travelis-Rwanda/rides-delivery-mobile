import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Keyboard,
  Modal,
  Platform,
  ScrollView,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  Button,
  EmptyState,
  Field,
  Header,
  Notice,
  Page,
  PageScroll,
} from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../auth/AuthProvider';
import { formatMoney } from '../delivery/services';
import { ParcelDetails } from '../parcel/ParcelDetails';
import { ProofPhoto } from '../parcel/ParcelJourney';
import { isParcelId, type ParcelMatching } from '../parcel/api';
import { useActivityRefresh } from '../parcel/activityQueries';
import { counterAmount, negotiationVersion } from '../parcel/negotiation';
import { tripLabels, type ParcelTrip } from '../parcel/tripApi';
import { useNow } from '../../hooks/useNow';
import {
  driverOfferState,
  parseDriverParcel,
  type DriverResponse,
  type DriverTripAction,
} from './api';
import {
  driverJobKey,
  driverKey,
  useDriverAction,
  useDriverDetail,
} from './queries';
import { proofForm, proofPhotoInput } from './proof';
import { directionsUrl } from '../trips/directions';

export function DriverJob({ id }: { id: string }) {
  const [directionsError, setDirectionsError] = useState('');
  const { state, get } = useAuth();
  const { matching, trip } = useDriverDetail(id);
  const client = useQueryClient();
  const session = state.status === 'signedIn' ? state.sessionId : undefined,
    driver = state.status === 'signedIn' ? state.account.id : '';
  const refresh = useCallback(
    () => client.invalidateQueries({ queryKey: driverKey(session) }),
    [client, session],
  );
  useActivityRefresh(refresh);
  const assigned =
    !!trip.data ||
    (!matching.isError && matching.data?.assignment.currentDriverId === driver);
  const job = useQuery({
    queryKey: driverJobKey(session, id),
    enabled: assigned && isParcelId(id),
    retry: false,
    queryFn: async ({ signal }) =>
      parseDriverParcel(await get(`/delivery-requests/${id}`, signal), id),
  });
  return (
    <Page avoidKeyboard>
      <Header title="Delivery job" />
      <PageScroll>
        {!isParcelId(id) ? (
          <Notice warning>This job reference is invalid.</Notice>
        ) : matching.isPending && trip.isPending ? (
          <ActivityIndicator accessibilityLabel="Loading assigned job" />
        ) : !assigned || job.isError ? (
          <EmptyState
            icon="help"
            title="This job is unavailable"
            description={
              job.error?.message ??
              'It is no longer assigned to your driver account, or its status could not be loaded.'
            }
          >
            <Button
              secondary
              label="Refresh job"
              onPress={() => void refresh()}
            />
          </EmptyState>
        ) : !job.data ? (
          <ActivityIndicator accessibilityLabel="Loading parcel details" />
        ) : (
          <View className="gap-5 pb-5 pt-2">
            <View className="gap-2">
              <Text className="text-[10px] font-medium tracking-[2px] text-primary">
                ASSIGNED DELIVERY
              </Text>
              <Text
                accessibilityRole="header"
                className="text-[27px] font-medium leading-9 text-foreground"
              >
                {job.data.destination}
              </Text>
              <Text className="text-xs leading-5 text-muted-foreground">
                Pickup · {job.data.pickup}
              </Text>
            </View>
            {trip.data &&
              ['booked', 'on-the-way', 'in-transit'].includes(
                trip.data.status,
              ) && (
                <Button
                  secondary
                  label={
                    trip.data.status === 'in-transit'
                      ? 'Directions to delivery'
                      : 'Directions to pickup'
                  }
                  icon="pin"
                  onPress={() => {
                    setDirectionsError('');
                    void Linking.openURL(
                      directionsUrl(
                        job.data!,
                        trip.data!.status === 'in-transit'
                          ? 'destination'
                          : 'pickup',
                      ),
                    ).catch(() =>
                      setDirectionsError(
                        'Directions could not be opened on this device.',
                      ),
                    );
                  }}
                />
              )}
            {!!directionsError && <Notice warning>{directionsError}</Notice>}
            {trip.data ? (
              <DriverTripControls
                key={`${session}:${id}`}
                trip={trip.data}
                stale={trip.isError}
              />
            ) : matching.data ? (
              <DriverOfferPanel
                key={`${session}:${id}`}
                id={id}
                driverId={driver}
                matching={matching.data}
                stale={matching.isError}
              />
            ) : null}
            {trip.isError && (
              <Notice warning>
                {trip.error.message} Delivery progress could not be refreshed.
              </Notice>
            )}
            {trip.data ? (
              <ParcelDetails request={job.data} />
            ) : (
              <View className="gap-3 rounded-[22px] border border-border bg-card p-5">
                <Text className="text-base font-medium text-foreground">
                  Parcel details
                </Text>
                <Text className="text-sm text-foreground">
                  {job.data.size} · {job.data.description}
                </Text>
                <Text className="text-xs leading-5 text-muted-foreground">
                  {job.data.urgent ? 'Urgent delivery' : 'Standard delivery'} ·{' '}
                  {job.data.packaging
                    ? 'Packaging requested'
                    : 'No packaging requested'}
                </Text>
                <Text className="text-xs leading-5 text-muted-foreground">
                  Contact details will appear here after payment is confirmed
                  and your trip is booked.
                </Text>
              </View>
            )}
            <Text
              selectable
              className="text-[10px] leading-5 text-muted-foreground"
            >
              Request reference · {id}
            </Text>
            <Button
              secondary
              label="Refresh job"
              onPress={() => void refresh()}
              loading={matching.isFetching || trip.isFetching || job.isFetching}
              icon={null}
            />
            <Button
              secondary
              label="Back to driver jobs"
              onPress={() => router.dismissTo('/driver-workspace')}
              icon={null}
            />
          </View>
        )}
      </PageScroll>
    </Page>
  );
}

function DriverOfferPanel({
  id,
  driverId,
  matching: n,
  stale,
}: {
  id: string;
  driverId: string;
  matching: ParcelMatching;
  stale: boolean;
}) {
  const { mutation, submit, busy, barrier } = useDriverAction(id);
  const [amount, setAmount] = useState(''),
    [error, setError] = useState(''),
    [intent, setIntent] = useState<DriverResponse | null>(null);
  const current = n.offers.at(-1);
  const now = useNow(!!current?.expiresAt);
  const offer = driverOfferState(n, driverId, now);
  const blocked = barrier === negotiationVersion(n),
    disabled = stale || busy || blocked;
  const changed =
    !!intent && (!offer.canRespond || offer.offer?.id !== intent.offerId);
  function counter() {
    try {
      const value = counterAmount(amount, n.minimumFare);
      setError('');
      Keyboard.dismiss();
      setIntent({ kind: 'counter', offerId: offer.offer!.id, amount: value });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <View className="gap-4 rounded-[24px] border border-border bg-card p-5">
      <Text
        accessibilityRole="header"
        className="text-xl font-medium text-foreground"
      >
        {n.status === 'locked'
          ? 'Fare agreed'
          : offer.offer?.by === 'customer'
            ? 'Customer counteroffer'
            : 'Waiting for the customer'}
      </Text>
      <Text className="text-[26px] font-medium text-primary">
        {formatMoney(n.lockedFare ?? offer.offer?.amount ?? n.minimumFare)}
      </Text>
      <Text className="text-xs leading-5 text-muted-foreground">
        Customer delivery fare includes the service fee and tax. Packaging is
        additional. Your driver fare is shown after the trip is booked.
      </Text>
      {n.status === 'locked' ? (
        <Notice>
          The customer must complete payment before you start the delivery. This
          job will move to Deliveries once payment is confirmed.
        </Notice>
      ) : (
        <>
          <Text className="text-xs text-muted-foreground">
            Minimum fare · {formatMoney(n.minimumFare)} · {offer.remaining}{' '}
            offers remaining
          </Text>
          {offer.secondsLeft !== null && (
            <Text
              accessibilityLiveRegion="polite"
              className="text-xs font-medium text-primary"
            >
              {offer.expired
                ? 'This customer offer has expired. Refreshing its status…'
                : `Customer offer expires in ${offer.secondsLeft}s`}
            </Text>
          )}
          {blocked && (
            <Notice warning>
              Your last response is still unconfirmed. Refresh the job to check
              for an update before responding again.
            </Notice>
          )}
          {offer.canRespond && (
            <>
              <Button
                label={`Accept customer offer · ${formatMoney(offer.offer!.amount)}`}
                disabled={disabled}
                onPress={() => {
                  mutation.reset();
                  setIntent({ kind: 'accept', offerId: offer.offer!.id });
                }}
                icon="check"
              />
              {offer.canCounter ? (
                <>
                  <Field
                    outlined
                    label="Your counteroffer (RWF)"
                    placeholder={`At least ${n.minimumFare.toLocaleString('en-US')}`}
                    value={amount}
                    onChangeText={(v) => {
                      setAmount(v);
                      setError('');
                    }}
                    error={error}
                    keyboardType="number-pad"
                    maxLength={20}
                    editable={!disabled}
                  />
                  <Button
                    secondary
                    label="Send driver counteroffer"
                    disabled={disabled}
                    onPress={counter}
                  />
                </>
              ) : (
                <Notice>
                  Your three offers have been used. Accept or decline this
                  customer offer.
                </Notice>
              )}
              <Button
                danger
                label="Decline customer offer"
                disabled={disabled}
                onPress={() => {
                  mutation.reset();
                  setIntent({ kind: 'decline', offerId: offer.offer!.id });
                }}
                icon={null}
              />
            </>
          )}
        </>
      )}
      {mutation.isError && <Notice warning>{mutation.error.message}</Notice>}
      {!!n.offers.length && (
        <View className="gap-3 border-t border-border pt-4">
          <Text className="text-sm font-medium text-foreground">
            Offer history
          </Text>
          {n.offers.slice(-12).map((o) => (
            <View key={o.id} className="flex-row justify-between gap-3">
              <Text className="flex-1 text-xs leading-5 text-muted-foreground">
                {o.by === 'customer'
                  ? 'Customer'
                  : o.driverId === driverId
                    ? 'You'
                    : 'Previous driver'}{' '}
                · {o.status}
              </Text>
              <Text className="text-xs font-medium text-foreground">
                {formatMoney(o.amount)}
              </Text>
            </View>
          ))}
        </View>
      )}
      {intent && (
        <Confirmation
          title={
            intent.kind === 'accept'
              ? 'Accept this customer offer?'
              : intent.kind === 'decline'
                ? 'Pass this job to the next driver?'
                : 'Send this counteroffer?'
          }
          busy={busy}
          close={() => setIntent(null)}
        >
          <Text className="text-sm leading-6 text-muted-foreground">
            {intent.kind === 'decline'
              ? 'Declining releases this assignment and the server will look for the next eligible driver.'
              : `Customer delivery fare · ${formatMoney(intent.kind === 'counter' ? intent.amount : (offer.offer?.amount ?? 0))}`}
          </Text>
          {changed && (
            <Notice warning>
              The customer offer changed. Close this dialog and review the
              latest job.
            </Notice>
          )}
          {mutation.isError && (
            <Notice warning>{mutation.error.message}</Notice>
          )}
          <Button
            danger={intent.kind === 'decline'}
            label={
              intent.kind === 'accept'
                ? 'Confirm acceptance'
                : intent.kind === 'decline'
                  ? 'Confirm decline'
                  : 'Confirm counteroffer'
            }
            loading={busy}
            disabled={disabled || changed}
            onPress={() =>
              submit({ type: 'offer', intent }, () => {
                setIntent(null);
                setAmount('');
                if (intent.kind === 'decline')
                  router.dismissTo('/driver-workspace');
              })
            }
          />
        </Confirmation>
      )}
    </View>
  );
}

function DriverTripControls({
  trip,
  stale,
}: {
  trip: ParcelTrip;
  stale: boolean;
}) {
  const { mutation, submit, busy } = useDriverAction(trip.requestId);
  const [intent, setIntent] = useState<DriverTripAction | null>(null);
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null),
    [choosing, setChoosing] = useState(false),
    [error, setError] = useState('');
  useEffect(
    () => () => {
      if (Platform.OS === 'web' && photo?.uri.startsWith('blob:'))
        URL.revokeObjectURL(photo.uri);
    },
    [photo],
  );
  async function choose() {
    if (choosing || busy) return;
    setChoosing(true);
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (!result.canceled) {
        const asset = result.assets[0];
        proofPhotoInput(asset);
        setPhoto(asset);
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'The proof photo could not be selected.',
      );
    } finally {
      setChoosing(false);
    }
  }
  const label =
    trip.status === 'booked'
      ? 'Start driving to pickup'
      : trip.status === 'on-the-way'
        ? 'Mark parcel picked up'
        : trip.status === 'in-transit'
          ? 'Mark parcel delivered'
          : null;
  function prepare() {
    mutation.reset();
    if (trip.status === 'booked') setIntent({ kind: 'start' });
    else if (trip.status === 'on-the-way') setIntent({ kind: 'pickup' });
    else if (trip.status === 'in-transit') {
      try {
        if (!photo) throw new Error('Choose a proof-of-delivery photo first.');
        setIntent({ kind: 'deliver', photo: proofForm(photo) });
      } catch (e) {
        setError((e as Error).message);
      }
    }
  }
  return (
    <View className="gap-5">
      <View className="gap-3 rounded-[24px] border border-primary/30 bg-card p-5">
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          className="text-[25px] font-medium text-foreground"
        >
          {tripLabels[trip.status]}
        </Text>
        <Text className="text-lg font-medium text-primary">
          Your fare · {formatMoney(trip.driverFare)}
        </Text>
        {trip.tip > 0 && (
          <Text className="text-sm text-foreground">
            Tip · {formatMoney(trip.tip)}
          </Text>
        )}
        <Text className="text-xs text-muted-foreground">
          Customer total paid · {formatMoney(trip.total)}
        </Text>
        {trip.status === 'delivered' && (
          <Notice>Waiting for the customer to confirm completion.</Notice>
        )}
        {trip.status === 'completed' && (
          <Notice>
            This delivery is complete.
            {trip.rating ? ` Customer rating · ${trip.rating.stars}/5` : ''}
          </Notice>
        )}
      </View>
      <View className="gap-4 rounded-[22px] border border-border bg-card p-5">
        <Text className="text-base font-medium text-foreground">
          Delivery timeline
        </Text>
        {trip.history.map((e) => (
          <View key={e.status} className="gap-1">
            <Text className="text-sm font-medium text-foreground">
              {tripLabels[e.status]}
            </Text>
            <Text className="text-[11px] text-muted-foreground">
              {new Date(e.at).toLocaleString()}
            </Text>
          </View>
        ))}
        {!!trip.pickupConfirmedAt && (
          <Text className="text-xs text-primary">
            Pickup confirmed by customer
          </Text>
        )}
      </View>
      {trip.status === 'in-transit' && (
        <View className="gap-4 rounded-[22px] border border-border bg-card p-5">
          <Text className="text-base font-medium text-foreground">
            Proof of delivery
          </Text>
          <Text className="text-xs leading-5 text-muted-foreground">
            Choose a clear delivery photo up to 5 MB. Uploading it and
            confirming delivery marks the parcel delivered.
          </Text>
          {photo && (
            <Image
              source={{ uri: photo.uri }}
              accessibilityLabel="Selected delivery proof"
              resizeMode="contain"
              style={{ width: '100%', height: 200, borderRadius: 12 }}
            />
          )}
          <Button
            secondary
            label={photo ? 'Change proof photo' : 'Choose proof photo'}
            loading={choosing}
            disabled={busy}
            onPress={() => void choose()}
            icon="image"
          />
          {!!error && <Notice warning>{error}</Notice>}
        </View>
      )}
      {trip.proofPhoto && <ProofPhoto trip={trip} />}
      {label && (
        <Button
          label={label}
          disabled={
            stale || choosing || (trip.status === 'in-transit' && !photo)
          }
          loading={busy}
          onPress={prepare}
        />
      )}
      {mutation.isError && <Notice warning>{mutation.error.message}</Notice>}
      {intent && (
        <Confirmation
          title={
            intent.kind === 'start'
              ? 'Start driving to pickup?'
              : intent.kind === 'pickup'
                ? 'Confirm parcel collected?'
                : 'Confirm parcel delivered?'
          }
          busy={busy}
          close={() => setIntent(null)}
        >
          <Text className="text-sm leading-6 text-muted-foreground">
            {intent.kind === 'start'
              ? 'Confirm you are heading to the pickup location.'
              : intent.kind === 'pickup'
                ? 'Only confirm after you have collected the parcel.'
                : 'Only confirm after handing over the parcel. The selected proof photo will be uploaded with this update.'}
          </Text>
          {mutation.isError && (
            <Notice warning>{mutation.error.message}</Notice>
          )}
          <Button
            label="Confirm delivery update"
            loading={busy}
            disabled={stale}
            onPress={() =>
              submit({ type: 'trip', intent }, () => {
                setIntent(null);
                setPhoto(null);
              })
            }
          />
        </Confirmation>
      )}
    </View>
  );
}
function Confirmation({
  title,
  busy,
  close,
  children,
}: {
  title: string;
  busy: boolean;
  close: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy) close();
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
              {title}
            </Text>
            {children}
            <Button
              secondary
              label="Not now"
              disabled={busy}
              onPress={close}
              icon={null}
            />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}
