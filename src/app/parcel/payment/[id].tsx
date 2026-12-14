import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator } from 'react-native';
import {
  Button,
  Header,
  Notice,
  Page,
  PageScroll,
} from '../../../components/ui/primitives';
import { useAuth } from '../../../features/auth/AuthProvider';
import { isParcelId } from '../../../features/parcel/api';
import { ParcelPayment } from '../../../features/parcel/ParcelPayment';
import {
  useParcelJob,
  useParcelMatching,
} from '../../../features/parcel/queries';

export default function ParcelPaymentScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { state } = useAuth();
  const job = useParcelJob(id);
  const matching = useParcelMatching(id, !!job.data);
  if (state.status !== 'signedIn') return null;
  return (
    <Page avoidKeyboard>
      <Header title="Payment" />
      <PageScroll>
        {!isParcelId(id) ||
        state.account.role !== 'customer' ||
        job.isError ||
        matching.search.isError ? (
          <>
            <Notice warning>
              {job.error?.message ??
                matching.search.error?.message ??
                (!isParcelId(id)
                  ? 'This parcel request reference is invalid.'
                  : 'Sign in with the customer account that owns this request.')}
            </Notice>
            <Button
              secondary
              label="Reload request"
              onPress={() => {
                void job.refetch();
                void matching.search.refetch();
              }}
            />
          </>
        ) : job.isPending || matching.search.isPending ? (
          <ActivityIndicator accessibilityLabel="Loading payment details" />
        ) : !matching.search.data ||
          matching.search.data.status !== 'locked' ? (
          <Notice warning>
            Accept a driver’s offer on your parcel request before continuing to
            payment.
          </Notice>
        ) : (
          <ParcelPayment
            key={`${state.sessionId}:${id}`}
            request={job.data}
            matching={matching.search.data}
          />
        )}
      </PageScroll>
    </Page>
  );
}
