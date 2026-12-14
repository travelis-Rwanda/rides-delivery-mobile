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
import { isParcelId } from '../../features/parcel/api';
import { ParcelDetails } from '../../features/parcel/ParcelDetails';
import { useParcel } from '../../features/parcel/ParcelProvider';
import { useParcelJob } from '../../features/parcel/queries';
import { ParcelNegotiation } from '../../features/parcel/ParcelNegotiation';
import {
  ParcelJourney,
  ParcelPaymentSummary,
} from '../../features/parcel/ParcelJourney';
import {
  useActivityRefresh,
  useParcelTrip,
} from '../../features/parcel/activityQueries';
import { useCallback, useEffect } from 'react';

export default function ParcelRequestScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { state } = useAuth();
  const job = useParcelJob(id);
  const trip = useParcelTrip(id, !!job.data);
  const { refetch: refetchJob } = job;
  const { refetch: refetchTrip } = trip;
  const refresh = useCallback(() => {
    void refetchJob();
    void refetchTrip();
  }, [refetchJob, refetchTrip]);
  useActivityRefresh(refresh);
  const { storageWarning, rememberRequest } = useParcel();
  const verifiedId = job.data?.id;
  useEffect(() => {
    if (verifiedId) void rememberRequest(verifiedId);
  }, [verifiedId, rememberRequest]);
  if (state.status !== 'signedIn') return null;
  const unavailable =
    !isParcelId(id) || job.isError || state.account.role !== 'customer';
  return (
    <Page avoidKeyboard>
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
                {trip.data ? 'DELIVERY DETAILS' : 'REQUEST CREATED'}
              </Text>
              <Text
                accessibilityRole="header"
                className="text-[26px] font-medium leading-9 text-foreground"
              >
                {trip.data
                  ? 'Your parcel, every step.'
                  : 'Your parcel request is saved.'}
              </Text>
              <Text className="text-xs leading-5 text-muted-foreground">
                Track your delivery and view its request and payment details.
              </Text>
            </View>
            {!!storageWarning && <Notice warning>{storageWarning}</Notice>}
            {trip.isError && (
              <Notice warning>
                {trip.error.message} Refresh to check the latest delivery
                status.
              </Notice>
            )}
            {trip.data ? (
              <ParcelJourney
                key={`${state.sessionId}:${id}`}
                trip={trip.data}
                stale={trip.isError}
              />
            ) : (
              <ParcelNegotiation request={job.data} />
            )}
            <ParcelPaymentSummary requestId={id} hasTrip={!!trip.data} />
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
              loading={job.isFetching || trip.isFetching}
              onPress={refresh}
              icon={null}
            />
            <Button
              label="Back to Activity"
              secondary
              onPress={() => router.dismissTo('/activity')}
              icon={null}
            />
          </View>
        )}
      </PageScroll>
    </Page>
  );
}
