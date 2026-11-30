import { contactErrors, isContact, type Contact } from './contact';
import { isShopTracking, type ShopTrackingEvent } from './shopTracking';
import {
  getService,
  previewCatalog,
  stockLimit,
  type ServiceId,
} from './services';
import { getMerchant } from '../merchants/catalog';
import {
  coordinateKey,
  isCoordinate,
  isRoadRoute,
  type Coordinate,
  type RoadRoute,
} from '../maps/places';
import {
  vehicleKinds,
  vehicleOptions,
  type VehicleKind,
} from '../negotiation/selection';

export type ParcelDirection = 'send' | 'receive';

export type DeliveryRequest = {
  id: string;
  service: ServiceId;
  merchantId?: string;
  parcelDirection?: ParcelDirection;
  bookingSource?: 'shop';
  shopTracking?: ShopTrackingEvent[];
  pickup: string;
  pickupPoint?: Coordinate;
  destination: string;
  destinationPoint?: Coordinate;
  roadRoute?: RoadRoute;
  description: string;
  method: 'pickup' | 'collection';
  size: 'Small' | 'Medium' | 'Large';
  // Urgent deliveries go to the nearest driver instead of the cheapest.
  urgent?: boolean;
  // The customer wants the item packaged, for an extra fee (parcel and cargo).
  packaging?: boolean;
  // The vehicle the customer chose. Without one, the suggested vehicle is used.
  vehicle?: VehicleKind;
  // Who the driver meets at each end, so they can reach them. Parcel and
  // cargo only.
  pickupContact?: Contact;
  receiverContact?: Contact;
  notes: string;
  quantities: Record<string, number>;
  createdAt: string;
  previewConfirmed: boolean;
};

export function selectedItems(request: DeliveryRequest) {
  if (request.service !== 'restaurant' && request.service !== 'shop') return [];
  const catalog = request.merchantId
    ? (getMerchant(request.merchantId, request.service)?.products ?? [])
    : previewCatalog[request.service];
  return catalog.flatMap((item) => {
    const quantity = request.quantities[item.id] ?? 0;
    return quantity > 0 ? [{ ...item, quantity }] : [];
  });
}

export function previewEstimate(request: DeliveryRequest) {
  const items = selectedItems(request);
  const subtotal = items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  );
  const transport =
    request.service === 'cargo'
      ? 12000
      : request.size === 'Large' && request.service === 'parcel'
        ? 3000
        : 1500;
  const serviceFee = request.service === 'cargo' ? 1000 : 500;
  return {
    subtotal,
    transport,
    serviceFee,
    total: subtotal + transport + serviceFee,
  };
}

export function validateRequest(
  request: DeliveryRequest,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const merchantOrder =
    request.service === 'restaurant' || request.service === 'shop';
  if (request.merchantId && !getMerchant(request.merchantId, request.service))
    errors.merchant = 'Choose a valid business for this service.';
  const merchant = getMerchant(request.merchantId, request.service);
  if (
    merchant &&
    Object.entries(request.quantities).some(
      ([id, quantity]) =>
        !merchant.products.some((item) => item.id === id) ||
        !Number.isSafeInteger(quantity) ||
        quantity < 0,
    )
  )
    errors.items = 'Check the items and quantities in this business’s basket.';
  if (!request.pickup.trim())
    errors.pickup =
      request.method === 'collection'
        ? 'Enter a collection point.'
        : 'Enter a pickup address.';
  if (!request.destination.trim())
    errors.destination = 'Enter a delivery address.';
  // A chosen vehicle has to be one that can carry this kind of delivery.
  if (
    !merchantOrder &&
    request.vehicle &&
    !vehicleOptions(request).includes(request.vehicle)
  )
    errors.vehicle = 'Choose a vehicle that can carry this item.';
  if (!merchantOrder && !request.description.trim())
    errors.description =
      request.parcelDirection === 'receive'
        ? 'Tell us what the sender is handing over.'
        : 'Tell us what you would like to send.';
  // Drivers on parcel and cargo jobs need someone to call at both ends.
  if (!merchantOrder) {
    Object.assign(errors, contactErrors('pickupContact', request.pickupContact));
    Object.assign(
      errors,
      contactErrors('receiverContact', request.receiverContact),
    );
  }
  if (merchantOrder) {
    const items = selectedItems(request);
    if (items.some((item) => item.quantity > stockLimit(item)))
      errors.items =
        'Adjust your basket to match available stock before continuing.';
    else if (items.length === 0)
      errors.items = 'Add at least one item to continue.';
  }
  const sameStop =
    request.pickupPoint && request.destinationPoint
      ? coordinateKey(request.pickupPoint) ===
        coordinateKey(request.destinationPoint)
      : request.pickup.trim().toLowerCase() ===
        request.destination.trim().toLowerCase();
  if (request.pickup.trim() && request.destination.trim() && sameStop)
    errors.destination = 'Choose a destination different from the pickup.';
  return errors;
}

export function isDeliveryRequest(value: unknown): value is DeliveryRequest {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    !!r.id &&
    !!getService(r.service) &&
    (r.parcelDirection === undefined ||
      (r.service === 'parcel' &&
        (r.parcelDirection === 'send' || r.parcelDirection === 'receive'))) &&
    (r.bookingSource === undefined ||
      (r.bookingSource === 'shop' &&
        r.service === 'parcel' &&
        !r.merchantId &&
        (r.parcelDirection === 'send' || r.parcelDirection === 'receive'))) &&
    (r.shopTracking === undefined ||
      (r.bookingSource === 'shop' &&
        isShopTracking(r.shopTracking, r.previewConfirmed))) &&
    (r.merchantId === undefined ||
      (typeof r.merchantId === 'string' &&
        !!getMerchant(r.merchantId, r.service))) &&
    ['pickup', 'destination', 'description', 'notes', 'createdAt'].every(
      (key) => typeof r[key] === 'string',
    ) &&
    (r.pickupPoint === undefined || isCoordinate(r.pickupPoint)) &&
    (r.destinationPoint === undefined || isCoordinate(r.destinationPoint)) &&
    (r.roadRoute === undefined ||
      (isCoordinate(r.pickupPoint) &&
        isCoordinate(r.destinationPoint) &&
        isRoadRoute(r.roadRoute))) &&
    Number.isFinite(Date.parse(r.createdAt as string)) &&
    (r.method === 'pickup' || r.method === 'collection') &&
    ['Small', 'Medium', 'Large'].includes(r.size as string) &&
    (r.urgent === undefined || typeof r.urgent === 'boolean') &&
    (r.packaging === undefined || typeof r.packaging === 'boolean') &&
    (r.vehicle === undefined ||
      vehicleKinds.includes(r.vehicle as VehicleKind)) &&
    (r.pickupContact === undefined || isContact(r.pickupContact)) &&
    (r.receiverContact === undefined || isContact(r.receiverContact)) &&
    typeof r.previewConfirmed === 'boolean' &&
    !!r.quantities &&
    typeof r.quantities === 'object' &&
    !Array.isArray(r.quantities) &&
    Object.values(r.quantities).every(
      (quantity) =>
        typeof quantity === 'number' &&
        Number.isSafeInteger(quantity) &&
        quantity >= 0,
    ) &&
    (r.merchantId === undefined ||
      Object.keys(r.quantities).every((id) =>
        getMerchant(r.merchantId, r.service)?.products.some(
          (item) => item.id === id,
        ),
      ))
  );
}
