import { useQueries, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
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
import { Icon } from '../../components/ui/Icon';
import { usePalette } from '../../hooks/usePalette';
import { useAuth } from '../auth/AuthProvider';
import { formatMoney, getService } from '../delivery/services';
import { isParcelId, parseParcelJob, type ParcelJob } from './api';
import {
  customerTripsKey,
  useActivityRefresh,
  useCustomerTrips,
} from './activityQueries';
import { parcelJobKey, parcelKey, useParcel } from './ParcelProvider';
import { tripLabels, type ParcelTrip } from './tripApi';

type Filter = 'Active' | 'Requests' | 'Past';
export function CustomerActivity() {
  const [filter, setFilter] = useState<Filter>('Active');
  const [limit, setLimit] = useState(10);
  const [reference, setReference] = useState('');
  const [referenceError, setReferenceError] = useState('');
  const { state, get } = useAuth();
  const parcel = useParcel();
  const trips = useCustomerTrips();
  const client = useQueryClient();
  const session = state.status === 'signedIn' ? state.sessionId : undefined;
  const accountId = state.status === 'signedIn' ? state.account.id : '';
  const refresh = useCallback(async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: customerTripsKey(session) }),
      client.invalidateQueries({ queryKey: [...parcelKey(session), 'job'] }),
    ]);
  }, [client, session]);
  useActivityRefresh(refresh);
  const knownTrips = new Set(trips.data?.map((t) => t.requestId));
  const requestIds = parcel.ids.filter((id) => !knownTrips.has(id));
  const visibleTrips = (trips.data ?? []).filter(
    (t) => (t.status === 'completed') === (filter === 'Past'),
  );
  const ids =
    filter === 'Requests'
      ? requestIds.slice(0, limit)
      : visibleTrips.slice(0, limit).map((t) => t.requestId);
  const jobs = useQueries({
    queries: ids.map((id) => ({
      queryKey: parcelJobKey(session, id),
      retry: false,
      enabled: session !== undefined,
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        parseParcelJob(
          await get(`/delivery-requests/${id}`, signal),
          accountId,
        ),
    })),
  });
  const total = filter === 'Requests' ? requestIds.length : visibleTrips.length;
  function open(id: string) {
    router.push({ pathname: '/parcel/[id]', params: { id } });
  }
  return (
    <Page>
      <Header title="Activity" back={false} />
      <PageScroll>
        <View className="mb-6 gap-2 pt-2">
          <Text className="text-[10px] font-medium tracking-[2px] text-primary">
            YOUR DELIVERIES
          </Text>
          <Text
            accessibilityRole="header"
            className="text-[29px] font-medium tracking-[-0.8px] text-foreground"
          >
            Every step, in one place.
          </Text>
          <Text className="text-xs leading-5 text-muted-foreground">
            Follow your deliveries, continue a request, or revisit a completed
            trip.
          </Text>
        </View>
        <View className="mb-5 flex-row gap-1 rounded-[16px] bg-muted p-1">
          {(['Active', 'Requests', 'Past'] as Filter[]).map((label) => (
            <Pressable
              key={label}
              accessibilityRole="tab"
              accessibilityState={{ selected: filter === label }}
              onPress={() => {
                setFilter(label);
                setLimit(10);
              }}
              className={`min-h-12 flex-1 items-center justify-center rounded-xl px-2 py-3 ${filter === label ? 'bg-card' : ''}`}
            >
              <Text
                className={`text-xs font-medium ${filter === label ? 'text-primary' : 'text-muted-foreground'}`}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        <View className="gap-4">
          {trips.isError && (
            <Notice warning>
              Your delivery history could not be refreshed.{' '}
              {trips.error.message}
            </Notice>
          )}
          {filter !== 'Requests' && trips.isPending ? (
            <ActivityIndicator accessibilityLabel="Loading delivery history" />
          ) : filter !== 'Requests' && trips.isError && !trips.data ? (
            <EmptyState
              icon="help"
              title="Delivery history is unavailable"
              description="Refresh your activity to load your latest deliveries."
            />
          ) : total === 0 ? (
            <EmptyState
              icon={filter === 'Past' ? 'clock' : 'parcel'}
              title={
                filter === 'Active'
                  ? 'No active deliveries yet'
                  : filter === 'Past'
                    ? 'No completed deliveries yet'
                    : 'No pending requests on this device'
              }
              description={
                filter === 'Active'
                  ? 'Your delivery appears here after payment is confirmed. Requests awaiting payment are in Requests.'
                  : filter === 'Past'
                    ? 'Completed deliveries will appear here with their details and receipts.'
                    : 'Requests created on this device appear here. You can also open a request using its reference below.'
              }
            />
          ) : (
            ids.map((id, index) => (
              <ActivityCard
                key={id}
                id={id}
                job={jobs[index]?.data}
                trip={filter === 'Requests' ? undefined : visibleTrips[index]}
                error={jobs[index]?.error?.message}
                open={() => open(id)}
              />
            ))
          )}
          {total > limit && (
            <Button
              secondary
              label="Show more deliveries"
              icon={null}
              onPress={() => setLimit((value) => value + 10)}
            />
          )}
          {filter === 'Requests' && (
            <>
              {parcel.loading && (
                <ActivityIndicator accessibilityLabel="Loading saved request references" />
              )}
              {!!parcel.storageWarning && (
                <Notice warning>{parcel.storageWarning}</Notice>
              )}
              <Text className="text-xs leading-5 text-muted-foreground">
                Requests awaiting payment are listed from this device. Your paid
                deliveries are available in Active and Past across devices.
              </Text>
              <View className="gap-4 rounded-[22px] border border-border bg-card p-5">
                <Text className="text-base font-medium text-foreground">
                  Have a request reference?
                </Text>
                <Field
                  outlined
                  label="Request reference"
                  placeholder="Paste your request reference"
                  value={reference}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={36}
                  error={referenceError}
                  onChangeText={(value) => {
                    setReference(value);
                    setReferenceError('');
                  }}
                />
                <Button
                  secondary
                  label="Open request"
                  icon={null}
                  onPress={() => {
                    const id = reference.trim();
                    if (!isParcelId(id))
                      setReferenceError(
                        'Enter the full request reference shown when your parcel was created.',
                      );
                    else open(id);
                  }}
                />
              </View>
            </>
          )}
          <Button
            secondary
            label="Refresh activity"
            icon={null}
            loading={trips.isFetching}
            onPress={() => void refresh()}
          />
        </View>
      </PageScroll>
    </Page>
  );
}

function ActivityCard({
  id,
  job,
  trip,
  error,
  open,
}: {
  id: string;
  job?: ParcelJob;
  trip?: ParcelTrip;
  error?: string;
  open: () => void;
}) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open parcel request ${id}`}
      onPress={open}
      className="gap-4 rounded-[22px] border border-border bg-card p-5 active:opacity-70"
    >
      <View className="flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-[14px] bg-primary/10">
          <Icon name="parcel" color={palette.primary} />
        </View>
        <View className="flex-1 gap-1">
          <Text className="text-sm font-medium text-foreground">
            {job
              ? `${getService(job.service)?.label ?? 'Parcel'} · ${job.size}`
              : 'Delivery request'}
          </Text>
          <Text className="text-[11px] text-primary">
            {trip
              ? tripLabels[trip.status]
              : 'Request created · open to continue'}
          </Text>
        </View>
        <Icon name="chevron" color={palette['muted-foreground']} size={17} />
      </View>
      {job ? (
        <View className="gap-2 border-t border-border pt-4">
          <Text
            numberOfLines={2}
            className="text-xs leading-5 text-muted-foreground"
          >
            From · {job.pickup}
          </Text>
          <Text numberOfLines={2} className="text-sm leading-5 text-foreground">
            To · {job.destination}
          </Text>
        </View>
      ) : (
        <Text className="text-xs text-muted-foreground">
          {error
            ? 'Address details unavailable. Open this delivery to retry.'
            : 'Loading address details…'}
        </Text>
      )}
      <View className="flex-row justify-between gap-3">
        <Text className="flex-1 text-[10px] text-muted-foreground">
          {trip || job
            ? new Date(trip?.createdAt ?? job!.createdAt).toLocaleDateString(
                undefined,
                { month: 'short', day: 'numeric', year: 'numeric' },
              )
            : 'Request saved'}
        </Text>
        {trip && (
          <Text className="text-xs font-medium text-foreground">
            Paid · {formatMoney(trip.total)}
          </Text>
        )}
      </View>
    </Pressable>
  );
}
