import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import {
  Button,
  EmptyState,
  Footer,
  Header,
  Notice,
  Page,
  PageScroll,
  StepIndicator,
} from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../../features/auth/AuthProvider';
import { RoadRouteCard } from '../../features/maps/components/RoadRouteCard';
import { routeKey } from '../../features/maps/places';
import { useParcel } from '../../features/parcel/ParcelProvider';
import { ParcelDetails } from '../../features/parcel/ParcelDetails';

export default function ParcelReviewScreen() {
  const { state } = useAuth();
  const { plan, setPlan, create, creating, createError } = useParcel();
  const [error, setError] = useState('');
  if (state.status !== 'signedIn') return null;
  if (state.account.role !== 'customer' || !plan)
    return (
      <Page>
        <Header title="Review parcel" />
        <PageScroll>
          <EmptyState
            title={
              state.account.role !== 'customer'
                ? 'Customer account required'
                : 'Prepare your parcel first'
            }
            description={
              state.account.role !== 'customer'
                ? 'Sign in with a customer account to send a parcel.'
                : 'Add pickup, delivery, and contact details before creating your request.'
            }
          >
            <Button label="Back to home" onPress={() => router.replace('/')} />
          </EmptyState>
        </PageScroll>
      </Page>
    );
  if (plan.createdId)
    return (
      <Redirect
        href={{ pathname: '/parcel/[id]', params: { id: plan.createdId } }}
      />
    );
  const request = plan.details;
  return (
    <Page>
      <Header title="Review parcel" />
      <PageScroll>
        <View className="gap-5 pb-4 pt-2">
          <StepIndicator step={3} />
          <Text
            accessibilityRole="header"
            className="text-[27px] font-medium leading-9 tracking-[-0.7px] text-foreground"
          >
            Ready to send?
          </Text>
          <Text className="text-[12px] leading-5 text-muted-foreground">
            Check your details. Confirming creates your parcel request with
            Rides. You can then find an eligible driver.
          </Text>
          <ParcelDetails request={request} />
          {request.pickupPoint && request.destinationPoint && (
            <RoadRouteCard
              key={routeKey(request.pickupPoint, request.destinationPoint)}
              pickup={request.pickupPoint}
              delivery={request.destinationPoint}
              route={request.roadRoute}
              onRoute={(roadRoute) => {
                if (!creating && !plan.uncertain)
                  setPlan({ ...request, roadRoute });
              }}
            />
          )}
          <Notice>
            The server will calculate the minimum fare when you find a driver.
            No payment is taken when you create this request.
          </Notice>
          {plan.uncertain && (
            <Notice warning>
              We couldn’t confirm whether your request was created. Please
              contact support before submitting it again to avoid duplicate
              requests.
            </Notice>
          )}
        </View>
      </PageScroll>
      <Footer>
        {!!(error || createError) && (
          <Text
            accessibilityRole="alert"
            className="text-xs leading-5 text-destructive"
          >
            {error || createError?.message}
          </Text>
        )}
        <Button
          label="Confirm parcel request"
          loading={creating}
          disabled={!!plan.uncertain}
          onPress={() => {
            setError('');
            void create().catch((failure: Error) => setError(failure.message));
          }}
          icon="check"
        />
        {!plan.uncertain && (
          <Button
            label="Edit details"
            secondary
            disabled={creating}
            onPress={() =>
              router.canGoBack()
                ? router.back()
                : router.replace({
                    pathname: '/delivery/[service]',
                    params: { service: 'parcel', direction: 'send' },
                  })
            }
            icon="edit"
          />
        )}
      </Footer>
    </Page>
  );
}
