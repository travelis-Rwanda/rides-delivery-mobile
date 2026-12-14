import { useQueries } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../auth/AuthProvider';
import { parseParcelJob } from './api';
import { parcelJobKey, useParcel } from './ParcelProvider';

export function ParcelActivity() {
  const { state, get } = useAuth();
  const { ids, loading, storageWarning } = useParcel();
  const [limit, setLimit] = useState(10);
  const sessionId = state.status === 'signedIn' ? state.sessionId : undefined;
  const accountId = state.status === 'signedIn' ? state.account.id : '';
  const jobs = useQueries({
    queries: ids.slice(0, limit).map((id) => ({
      queryKey: parcelJobKey(sessionId, id),
      enabled: sessionId !== undefined,
      retry: false,
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        parseParcelJob(
          await get(`/delivery-requests/${id}`, signal),
          accountId,
        ),
    })),
  });
  if (state.status !== 'signedIn' || state.account.role !== 'customer')
    return null;
  return (
    <View className="gap-3 pb-5">
      {(ids.length > 0 || loading || storageWarning) && (
        <Text
          accessibilityRole="header"
          className="text-base font-medium text-foreground"
        >
          Parcel requests
        </Text>
      )}
      {loading && (
        <Text className="text-xs text-muted-foreground">
          Loading saved request references…
        </Text>
      )}
      {!!storageWarning && (
        <Text
          accessibilityRole="alert"
          className="text-xs leading-5 text-destructive"
        >
          {storageWarning}
        </Text>
      )}
      {jobs.map((job, index) => (
        <View
          key={ids[index]}
          className="gap-2 rounded-[20px] border border-border bg-card p-4"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open parcel request ${ids[index]}`}
            onPress={() =>
              router.push({
                pathname: '/parcel/[id]',
                params: { id: ids[index] },
              })
            }
            className="min-h-12 justify-center gap-2"
          >
            <Text className="text-[13px] font-medium text-foreground">
              {job.data ? `Send parcel · ${job.data.size}` : 'Parcel request'}
            </Text>
            <Text className="text-xs leading-5 text-muted-foreground">
              {job.data?.destination ??
                (job.isError
                  ? 'Couldn’t load request details. Open to retry.'
                  : 'Loading parcel details…')}
            </Text>
            <Text className="text-[10px] text-muted-foreground">
              Reference · {ids[index]}
            </Text>
          </Pressable>
          {job.isError && (
            <Button
              label="Retry request"
              secondary
              loading={job.isFetching}
              onPress={() => void job.refetch()}
              icon={null}
            />
          )}
        </View>
      ))}
      {ids.length > limit && (
        <Button
          label="Show more parcel requests"
          secondary
          onPress={() => setLimit((count) => count + 10)}
          icon={null}
        />
      )}
    </View>
  );
}
