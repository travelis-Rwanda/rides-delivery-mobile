# rides-delivery-mobile

Expo mobile app using NativeWind 4 and Tailwind CSS 3.

## Run locally

The app uses Expo SDK 58, React Native, TypeScript, Expo Router, NativeWind 4,
Tailwind CSS 3, and TanStack Query 5. API requests use the authenticated fetch
helpers in `src/features/auth/`; Axios is not used.

```sh
npm ci
cp .env.example .env.local
npm start
```

Set the frontend API URL in `.env.local`:

```dotenv
EXPO_PUBLIC_RIDES_API_URL=https://rides-delivery-backend.onrender.com/api
```

Use `npm run android`, `npm run ios`, or `npm run web` to open a specific platform.
Restart Expo with `npm start -- --clear` after changing environment variables.
`EXPO_PUBLIC_*` values are included in the app bundle: never put passwords, API
secrets, database credentials, or signing secrets in them. The deployed contract
is available in [Swagger](https://rides-delivery-backend.onrender.com/api-docs/).

## Authentication and shared Profile

The app opens to Sign in until a backend account is authenticated. TanStack Query
handles sign-in and profile data through `POST /api/auth/login` and
`GET /api/auth/me`. Native sessions use Expo SecureStore and are associated with
the API URL. Web sessions remain in memory and end on page reload. Requests attach
the bearer token through `AuthProvider`; logout clears the session and its cached
API data. Backend test credentials are managed separately and must not be added
to this README or committed to the frontend.

The shared bottom navigation contains **Home**, **Activity**, **Help**, and
**Profile**. Profile replaces the former Home-header Account button. Its reusable
screen lives in `src/features/profile/ProfileScreen.tsx`; `/account` redirects
to `/profile` for older links. Profile includes account details, editing, map or
current-location address selection, password changes, and a destructive logout
confirmation dialog. Driver accounts also have an availability control.

## Customer Send Parcel integration

New customer Send Parcel requests use the backend. Receive Parcel, Cargo,
Restaurant, Shop, and merchant workspace features still include local previews;
they are separate from this integrated flow.

1. Complete the parcel form and review the pickup, destination, contacts, size,
   packaging, priority, and notes. The review submits `POST /api/delivery-requests`.
2. Start driver matching through `POST /api/delivery-requests/{id}/negotiation`.
   The server owns minimum fares, eligible drivers, assignment, and opening offers.
3. Read the current negotiation, submit counteroffers, or accept the driver's
   offer. TanStack Query polls while negotiation is active. The UI respects the
   server's current turn, expiry, minimum fare, and three-message limit per side.
4. Accepting an offer locks the fare and opens payment. MTN Mobile Money and
   Airtel Money requests submit only the method and phone number; the backend
   computes the total. Packaging is shown as an estimate before submission
   because the API has no quote endpoint. The payment screen shows the returned
   total, polls status, supports cancellation/retry, and displays confirmed
   payment details. The app never asks for a Mobile Money PIN or submits its own
   payment approval.
5. After the backend confirms payment, it creates the trip. Activity and delivery
   details show its actual progress. The assigned driver reports pickup and
   delivery; delivery requires a proof photo. The customer can confirm pickup,
   confirm completion after delivery, and submit one driver rating.

Create, offer, and payment mutations are not automatically retried. Fresh reads,
duplicate-tap guards, and recovery reads protect against stale screens and lost
responses. An uncertain payment request is recorded locally by API/account/request
so reopening the app does not automatically submit another payment.

### Activity and delivery details

Customer Activity opens on **Active**. **Active** and **Past** use
`GET /api/trips?role=customer` and work across devices. Cards open request/contact
details, a delivery timeline, payment receipt, and authenticated proof-photo
viewing. Status reads refresh on focus, app foregrounding, and polling; customer
confirmation/rating actions refresh the relevant history caches.

**Requests** lists backend requests using references saved for the current API
and account on this device. A request-reference lookup supports opening another
owned request and remembering its shortcut. These are real backend requests,
not saved preview plans. The saved-on-device plans section has been removed from
customer Activity.

The backend currently has no account-wide list endpoint for unpaid
`/delivery-requests`. Requests created on another device need their reference
until that endpoint exists. Do not substitute legacy `/api/deliveries` IDs:
that API uses a different model from the parcel flow.

### Testing the customer flow

Use an authenticated customer and an eligible, active, available backend driver.
Vehicle capability controls eligibility; a Hilux can carry a small parcel. The
server ranks eligible drivers, so a particular test driver is not guaranteed
when other drivers are available. Coordinates are needed for realistic nearest-
driver testing. Customer and driver web sessions can run in separate browser
contexts; API/device storage is isolated by signed-in account where applicable.

Create a request, find a driver, negotiate or accept, then open payment. Check
pending/failed/cancelled/confirmed status in the app; inspecting the database is
not necessary. Once payment is confirmed, open Activity → Active and its details.
Advance the assigned driver's trip through on-the-way, in-transit, and delivered
with proof, then confirm completion as the customer and check Activity → Past.
Sign in as the assigned driver in a separate browser context to respond to the
customer’s offer and advance the paid delivery from the driver workspace.

The checked backend defaults to a mock Mobile Money adapter. Its live provider
adapter is unfinished: frontend payment confirmation is not evidence of a real
charge in mock mode. Live payment-provider work belongs to the backend team.
Ownership/stale-offer backend fixes prepared earlier also need that team's review
and deployment. Request editing/cancellation and restarting a search with no
available drivers need suitable endpoints. Local browser/database tests and Expo
exports do not replace a complete deployed end-to-end test.

## Driver workspace integration

Authentication uses the backend account role. Drivers are routed to
`/driver-workspace`; other roles keep the customer home. Driver routes are
protected from non-driver accounts, and the driver entry has been removed from
Help/FAQ. The workspace has Jobs, Deliveries, and the shared Profile tab. It uses
the authenticated driver ID throughout; the mock driver selector is removed.

- Jobs reads `/api/drivers/me/jobs`. These are summaries, so job details fetch the
  full negotiation before enabling offer actions. Drivers can counter, accept,
  or decline current customer offers within the server's turn/deadline limits.
- Declining releases the assignment to the next eligible driver. Fresh reads and
  assignment checks prevent responding through an outdated screen. Mutations
  never automatically replay a POST after a lost response.
- Deliveries reads `/api/trips?role=driver`. A trip must exist before driving and
  pickup controls are available; accepting a fare alone does not book a trip.
  Drivers can mark on-the-way, in-transit, and delivered, with a required image
  upload up to 5 MB for delivery. Delivery completion remains the customer's
  action. Proof photos can be viewed through the authenticated API.
- Customer contact details appear after the trip is booked. Directions open the
  pickup/delivery coordinates in Maps. The dashboard shows backend earnings for
  completed deliveries and the driver's availability control.
- Profile is shared with the customer workspace and retains password changes,
  address editing, availability, and the logout dialog. `/account` resolves to
  the current role's Profile tab.

The driver must already have an eligible vehicle capability configured through
`POST /api/drivers/me/capability`; there is no read endpoint for those settings.
This first driver integration supports customer Send Parcel jobs. Other service
flows, live provider processing, live GPS tracking, and backend authorization
fixes still need their respective work. Browser checks use isolated local data;
no test should mark a deployed user's parcel picked up or delivered without
explicit authorization.

## Other service previews

Business browsing lives in `src/features/merchants/`, with routes at
`/browse/[service]` and `/merchant/[id]`. Fictional businesses demonstrate search,
categories, menus/catalogues, quantity controls, baskets, delivery details, and
preview confirmation. Merchant IDs and prices come from the local catalogue;
there is no live merchant integration yet. Other service previews use the local
`DeliveryProvider` and must not be presented as paid backend parcel trips.
Bundled catalogue-photo sources are documented in `assets/catalog/README.md`.

## Shared UI and navigation

Shared controls are in `src/components/ui/`; parcel API models and hooks are in
`src/features/parcel/`. Routes live under `src/app/` and use Expo Router.
`AnimatedTabBar` provides equal-width touch targets, accessible selection state,
safe-area spacing, and a reduced-motion-aware Reanimated indicator. Its four tab
scenes retain their views between tab changes. Profile content is shared rather
than duplicated for individual workspaces.

Home cards use `ScrollPressable` inside `PageScroll` to avoid opening a card after
a scroll gesture. Explicit page, safe-area, and window backgrounds follow the
system theme. Expo SystemUI sets the native window background; Android stack
screens slide horizontally.

Forms use `<Page avoidKeyboard>` and `PageScroll` to reveal the focused field
above the keyboard and footer. Scrolling preserves focus and controls remain
usable while editing. These controls use installed Expo/React Native modules.

## Address search and route previews

Use **Find on map** beside either address to search a street or landmark in
Rwanda, choose a nearby result, or tap the map to place a pin. The customer’s
side of a parcel trip can start with the phone’s current location. Sample
restaurant and shop pickups use their assigned Kigali pins. Routes load automatically once both stops have pins, showing road distance and
estimated driving time. Pan or zoom the larger map to inspect the route. Typing a replacement address clears the old pin and route.
Addresses can still be entered manually, and saved requests can store the pins
and route alongside their existing details. For integrated Send Parcel requests, the backend calculates the fare using the
submitted route metrics; local previews retain illustrative estimates.

The preview uses [Photon](https://github.com/komoot/photon) for address search
as you type and nearby suggestions, and
[FOSSGIS OSRM](https://routing.openstreetmap.de/about.html) for driving routes. These are low-volume demo endpoints. Use approved services
before a production rollout. Set `EXPO_PUBLIC_ADDRESS_SEARCH_URL` to a
Photon-compatible search endpoint and `EXPO_PUBLIC_ROAD_ROUTE_URL` to an
OSRM-compatible driving endpoint ending in `/route/v1/driving`.
`EXPO_PUBLIC_MAP_TILE_URL` can override the OpenStreetMap tile URL used in the web
preview. Keep provider secrets on a server.

Native maps run in Expo Go. For a standalone Android build, set
`GOOGLE_MAPS_ANDROID_API_KEY` to a Maps SDK for Android key restricted to the
app’s package and signing certificate, then rebuild. iOS uses Apple Maps.

## Styling

The UI bundles the supplied Rides logo at `assets/brand/rides-logo.png` and the
installed Stolzl Regular, Medium, and Bold faces under `assets/fonts/`. Expo Font
loads the three weights as one `Stolzl` family before rendering the app. Shared
text and field primitives, plus the navigation labels, all use that family.
The PNG is preserved with its original transparency.

The approved Rides light and dark palettes live in `src/constants/colors.js`.
`tailwind.config.js` turns these tokens into CSS variables and semantic utilities.
The app follows the device's light/dark appearance automatically. On iOS,
primary/tint/star, warning, destructive, and accent foreground use Apple system
colors; Android and web use the supplied hex values. Brand success green stays
separate from system green. Muted tokens retain their supplied alpha values.

```tsx
<View className="flex-1 bg-background p-6">
  <View className="rounded-2xl border border-border bg-card p-4">
    <Text className="text-lg font-bold text-foreground">Delivery details</Text>
    <Text className="text-muted-foreground">Your delivery updates</Text>
    <Text className="text-primary">View delivery</Text>
    <Text className="bg-success-muted text-success">Delivered</Text>
  </View>
</View>
```

Other tokens include `secondary`, `accent`, `warning`, `destructive`, `input`,
`surface`, and foreground variants such as `text-primary-foreground`.
Aliases include `tint`, `star`, `brand-green`, `surface-alt`, and `system-blue`.
Opaque colors support opacity modifiers, for example `bg-primary/50` on Android
and web. Use the explicit muted tokens for the approved translucent colors.

After changing Babel, Metro, or theme configuration, restart Metro with:

```sh
npm start -- --clear
```

Rebuild an existing development client after adding native dependencies.

## Checks

```sh
npm run lint
npm run typecheck
npm test
```

Setup follows the [NativeWind installation guide](https://www.nativewind.dev/docs/getting-started/installation).

Map pins resolve nearby street/place names through Photon reverse geocoding while retaining the exact selected coordinates. Set `EXPO_PUBLIC_ADDRESS_REVERSE_URL` for a custom Photon-compatible reverse endpoint; by default it is derived from the search URL. Routes automatically share the two selected coordinates with the configured routing provider.
