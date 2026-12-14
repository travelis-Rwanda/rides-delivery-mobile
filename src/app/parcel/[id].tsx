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

export default function ParcelRequestScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { state } = useAuth();
  const job = useParcelJob(id);
  const { storageWarning } = useParcel();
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
                REQUEST CREATED
              </Text>
              <Text
                accessibilityRole="header"
                className="text-[26px] font-medium leading-9 text-foreground"
              >
                Your parcel request is saved.
              </Text>
              <Text className="text-xs leading-5 text-muted-foreground">
                Track your driver search and fare agreement. Your request
                reference is shown below.
              </Text>
            </View>
            {!!storageWarning && <Notice warning>{storageWarning}</Notice>}
            <ParcelNegotiation request={job.data} />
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
