import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import {
  Button,
  EmptyState,
  Header,
  Notice,
  Page,
  PageScroll,
} from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { AuthApiError } from '../../features/auth/api';
import { useAuth } from '../../features/auth/AuthProvider';
import { formatMoney } from '../../features/delivery/services';
import { isParcelId } from '../../features/parcel/api';
import { ParcelDetails } from '../../features/parcel/ParcelDetails';
import { useParcel } from '../../features/parcel/ParcelProvider';
import { useParcelJob, useParcelMatching } from '../../features/parcel/queries';

export default function ParcelRequestScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { state } = useAuth();
  const job = useParcelJob(id);
  const { search, start } = useParcelMatching(id, !!job.data);
  const { storageWarning } = useParcel();
  if (state.status !== 'signedIn') return null;
  const unavailable =
    !isParcelId(id) || job.isError || state.account.role !== 'customer';
  return (
    <Page>
      <Header title="Parcel request" />
      <PageScroll>
        {unavailable ? (
          <EmptyState
            icon="help"
            title="Couldn’t open this parcel request"
            description={
              job.error instanceof AuthApiError && job.error.status === 404
                ? 'This request could not be found. Check its reference.'
                : (job.error?.message ??
                  'Open a parcel request from Activity using a customer account.')
            }
          >
            {isParcelId(id) && (
              <Button
                label="Try again"
                loading={job.isFetching}
                onPress={() => void job.refetch()}
              />
            )}
          </EmptyState>
        ) : !job.data ? (
          <View className="items-center gap-3 py-16">
            <ActivityIndicator />
            <Text className="text-xs text-muted-foreground">
              Loading your parcel…
            </Text>
          </View>
        ) : (
          <View className="gap-5 pb-5 pt-2">
            <View className="gap-2">
              <Text className="text-[10px] font-medium tracking-wider text-primary">
                REQUEST CREATED
              </Text>
              <Text
                accessibilityRole="header"
                className="text-[26px] font-medium leading-9 text-foreground"
              >
                Your parcel request is saved.
              </Text>
              <Text className="text-xs leading-5 text-muted-foreground">
                Find a driver for this pickup and delivery. Your request
                reference is shown below.
              </Text>
            </View>
            {!!storageWarning && <Notice warning>{storageWarning}</Notice>}
            <View className="gap-4 rounded-[22px] border border-border bg-card p-5">
              {search.isPending ||
              (search.data === undefined && search.isFetching) ? (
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
              ) : search.data ? (
                <>
                  <Text
                    accessibilityRole="header"
                    className="text-xl font-medium text-foreground"
                  >
                    {search.data.status === 'locked'
                      ? 'Fare agreed'
                      : search.data.assignment.currentDriverId
                        ? 'Driver found'
                        : 'No driver available'}
                  </Text>
                  {search.data.assignment.currentDriverId ? (
                    <>
                      <Text className="text-xs leading-5 text-muted-foreground">
                        {search.data.assignment.basis === 'nearest'
                          ? 'Matched by distance for your urgent request.'
                          : 'Matched by the lowest eligible opening offer.'}
                      </Text>
                      <Text className="text-xs text-muted-foreground">
                        Server minimum fare ·{' '}
                        {formatMoney(search.data.minimumFare)}
                      </Text>
                      {search.data.status === 'locked' ? (
                        <Text className="text-lg font-medium text-primary">
                          Agreed fare · {formatMoney(search.data.lockedFare!)}
                        </Text>
                      ) : (
                        (() => {
                          const offer = [...search.data.offers]
                            .reverse()
                            .find(
                              (entry) =>
                                entry.driverId ===
                                  search.data!.assignment.currentDriverId &&
                                entry.by === 'driver' &&
                                entry.status === 'pending',
                            );
                          return offer ? (
                            <Text className="text-lg font-medium text-primary">
                              Opening offer · {formatMoney(offer.amount)}
                            </Text>
                          ) : (
                            <Text className="text-sm text-muted-foreground">
                              Waiting for the assigned driver’s offer.
                            </Text>
                          );
                        })()
                      )}
                      <Text className="text-xs leading-5 text-muted-foreground">
                        No booking or payment has been confirmed for this
                        request.
                      </Text>
                    </>
                  ) : (
                    <Text className="text-xs leading-5 text-muted-foreground">
                      No eligible driver was available when this search started.
                      Your request is saved. Contact support if you need help
                      arranging delivery.
                    </Text>
                  )}
                  <Button
                    label="Refresh driver status"
                    secondary
                    loading={search.isFetching}
                    onPress={() => void search.refetch()}
                    icon={null}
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
                    We’ll check available drivers who can carry your parcel and
                    return their opening offer.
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
                      if (!start.isPending) start.mutate();
                    }}
                  />
                </>
              )}
            </View>
            <ParcelDetails request={job.data} />
            <View className="gap-2 rounded-[18px] bg-card p-4">
              <Text className="text-xs text-muted-foreground">
                Request reference
              </Text>
              <Text selectable className="text-xs leading-5 text-foreground">
                {id}
              </Text>
              <Text className="text-xs text-muted-foreground">
                {new Date(job.data.createdAt).toLocaleString()}
              </Text>
            </View>
            <Button
              label="Reload request"
              secondary
              loading={job.isFetching}
              onPress={() => void job.refetch()}
              icon={null}
            />
            <Button
              label="Back to Activity"
              secondary
              onPress={() => router.replace('/activity')}
              icon={null}
            />
          </View>
        )}
      </PageScroll>
    </Page>
  );
}
