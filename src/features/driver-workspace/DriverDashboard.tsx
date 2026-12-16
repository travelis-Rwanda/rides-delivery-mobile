import {
  useQueries,
  useQuery,
  useQueryClient,
  useMutation,
} from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import {
  Button,
  EmptyState,
  Header,
  Notice,
  Page,
  PageScroll,
} from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../auth/AuthProvider';
import { formatMoney } from '../delivery/services';
import { useActivityRefresh } from '../parcel/activityQueries';
import { tripLabels } from '../parcel/tripApi';
import { driverJobKey, driverKey, useDriverLists } from './queries';
import { parseDriverParcel } from './api';
import { DriverUnavailableDialog } from './DriverUnavailableDialog';

export function DriverDashboard({
  deliveries = false,
}: {
  deliveries?: boolean;
}) {
  const { state, get, toggleAvailability } = useAuth();
  const { jobs, trips } = useDriverLists();
  const client = useQueryClient();
  const session = state.status === 'signedIn' ? state.sessionId : undefined;
  const [filter, setFilter] = useState<'Active' | 'Past'>('Active'),
    [limit, setLimit] = useState(10);
  const [unavailableOpen, setUnavailableOpen] = useState(false);
  const refresh = useCallback(
    () => client.invalidateQueries({ queryKey: driverKey(session) }),
    [client, session],
  );
  useActivityRefresh(refresh);
  const availability = useMutation({
    mutationFn: (available: boolean) => toggleAvailability(available),
    retry: false,
    networkMode: 'always',
    onSuccess: () => setUnavailableOpen(false),
  });
  const tripIds = new Set(trips.data?.map((t) => t.requestId));
  const offers = (jobs.data ?? []).filter((j) => !tripIds.has(j.requestId));
  const history = (trips.data ?? []).filter(
    (t) => (t.status === 'completed') === (filter === 'Past'),
  );
  const records = deliveries ? history : offers;
  const ids = records.slice(0, limit).map((r) => r.requestId);
  const details = useQueries({
    queries: ids.map((id) => ({
      queryKey: driverJobKey(session, id),
      retry: false,
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        parseDriverParcel(await get(`/delivery-requests/${id}`, signal), id),
    })),
  });
  const earnings = useQuery({
    queryKey: [...driverKey(session), 'earnings'],
    enabled:
      !deliveries &&
      state.status === 'signedIn' &&
      state.account.role === 'driver',
    retry: false,
    queryFn: async ({ signal }) => {
      const v = await get('/drivers/me/earnings', signal);
      if (
        !v ||
        typeof v !== 'object' ||
        !['today', 'thisWeek', 'allTime', 'deliveries'].every(
          (k) =>
            k in v &&
            Number.isSafeInteger((v as Record<string, unknown>)[k]) &&
            Number((v as Record<string, unknown>)[k]) >= 0,
        )
      )
        throw new Error('Earnings could not be verified.');
      return v as {
        today: number;
        thisWeek: number;
        allTime: number;
        deliveries: number;
      };
    },
    refetchInterval: 15000,
  });
  if (state.status !== 'signedIn' || state.account.role !== 'driver')
    return null;
  const data = deliveries ? trips : jobs;
  return (
    <Page>
      <Header
        title={deliveries ? 'Your deliveries' : 'Driver workspace'}
        back={false}
      />
      <PageScroll>
        <View className="gap-5 pb-5 pt-2">
          <View className="gap-2">
            <Text className="text-[10px] font-medium tracking-[2px] text-primary">
              {deliveries ? 'DELIVERY HISTORY' : 'RIDES DRIVER'}
            </Text>
            <Text
              accessibilityRole="header"
              className="text-[28px] font-medium leading-9 text-foreground"
            >
              {deliveries
                ? 'Your deliveries, every step.'
                : `Ready, ${state.account.username}?`}
            </Text>
            <Text className="text-xs leading-5 text-muted-foreground">
              {deliveries
                ? 'Open an assigned trip to view its details and update delivery progress.'
                : 'Customer offers and jobs assigned to your driver account appear here.'}
            </Text>
          </View>
          {!deliveries && (
            <View className="gap-3 rounded-[22px] border border-border bg-card p-5">
              <Text className="text-base font-medium text-foreground">
                {state.account.isAvailable
                  ? 'Available for new jobs'
                  : 'Unavailable for new jobs'}
              </Text>
              <Text className="text-xs leading-5 text-muted-foreground">
                You can continue an assigned delivery while unavailable.
              </Text>
              <Button
                secondary
                label={
                  state.account.isAvailable ? 'Go unavailable' : 'Go available'
                }
                loading={availability.isPending}
                onPress={() => {
                  availability.reset();
                  if (state.account.isAvailable) setUnavailableOpen(true);
                  else availability.mutate(true);
                }}
                icon={null}
              />
              {availability.isError && (
                <Notice warning>{availability.error.message}</Notice>
              )}
            </View>
          )}
          {!deliveries && earnings.data && (
            <View className="gap-3 rounded-[22px] border border-border bg-card p-5">
              <Text className="text-base font-medium text-foreground">
                Completed delivery earnings
              </Text>
              <Text className="text-[26px] font-medium text-primary">
                {formatMoney(earnings.data.today)}
              </Text>
              <Text className="text-xs text-muted-foreground">
                Today · Kigali time
              </Text>
              <Text className="text-xs leading-5 text-muted-foreground">
                This week · {formatMoney(earnings.data.thisWeek)}
                {'\n'}All time · {formatMoney(earnings.data.allTime)} ·{' '}
                {earnings.data.deliveries} completed
              </Text>
            </View>
          )}
          {!deliveries && earnings.isError && (
            <Notice warning>
              {earnings.error.message} Jobs remain available below.
            </Notice>
          )}
          {deliveries && (
            <View className="flex-row gap-2">
              {(['Active', 'Past'] as const).map((v) => (
                <Pressable
                  key={v}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: filter === v }}
                  onPress={() => {
                    setFilter(v);
                    setLimit(10);
                  }}
                  className={`min-h-12 flex-1 items-center justify-center rounded-xl border ${filter === v ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}
                >
                  <Text className="text-sm font-medium text-foreground">
                    {v}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          {data.isError && (
            <Notice warning>
              {data.error.message} Refresh to check your latest jobs.
            </Notice>
          )}
          {!deliveries && trips.isError && (
            <Notice warning>
              Paid delivery status could not be loaded. Open a job to check its
              latest state.
            </Notice>
          )}
          {data.isPending ? (
            <ActivityIndicator accessibilityLabel="Loading assigned driver jobs" />
          ) : !records.length ? (
            <EmptyState
              icon="parcel"
              title={
                data.isError
                  ? 'Jobs are unavailable'
                  : deliveries
                    ? filter === 'Past'
                      ? 'No completed deliveries'
                      : 'No active deliveries'
                    : 'No offers waiting'
              }
              description={
                deliveries
                  ? 'Booked trips appear after the customer’s payment is confirmed.'
                  : 'Stay available with an eligible vehicle capability to receive customer requests.'
              }
            />
          ) : (
            ids.map((id, index) => {
              const t = deliveries ? history[index] : undefined,
                j = !deliveries ? offers[index] : undefined,
                detail = details[index];
              return (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  accessibilityLabel={`Open driver job ${id}`}
                  onPress={() =>
                    router.push({
                      pathname: '/driver-workspace/jobs/[id]',
                      params: { id },
                    })
                  }
                  className="gap-3 rounded-[22px] border border-border bg-card p-5"
                >
                  <Text className="text-xs font-medium text-primary">
                    {t
                      ? tripLabels[t.status]
                      : j?.status === 'locked'
                        ? 'Fare agreed · awaiting payment'
                        : 'Negotiation open'}
                  </Text>
                  <Text className="text-base font-medium text-foreground">
                    {detail.data?.destination ??
                      (detail.isError
                        ? 'Open to check request details'
                        : 'Loading destination…')}
                  </Text>
                  <Text
                    numberOfLines={2}
                    className="text-xs leading-5 text-muted-foreground"
                  >
                    {detail.data
                      ? `Pickup · ${detail.data.pickup}`
                      : `Reference · ${id}`}
                  </Text>
                  {t && (
                    <Text className="text-sm font-medium text-foreground">
                      Your fare · {formatMoney(t.driverFare)}
                      {t.tip ? ` + ${formatMoney(t.tip)} tip` : ''}
                    </Text>
                  )}
                  {j?.lockedFare && (
                    <Text className="text-xs text-muted-foreground">
                      Agreed customer fare · {formatMoney(j.lockedFare)}
                    </Text>
                  )}
                </Pressable>
              );
            })
          )}
          {records.length > limit && (
            <Button
              secondary
              label="Show more jobs"
              onPress={() => setLimit((n) => n + 10)}
              icon={null}
            />
          )}
          <Button
            secondary
            label={deliveries ? 'Refresh deliveries' : 'Refresh jobs'}
            loading={data.isFetching}
            onPress={() => void refresh()}
            icon={null}
          />
        </View>
      </PageScroll>
      {unavailableOpen && (
        <DriverUnavailableDialog
          busy={availability.isPending}
          error={availability.error?.message}
          onClose={() => setUnavailableOpen(false)}
          onConfirm={() => availability.mutateAsync(false)}
        />
      )}
    </Page>
  );
}
