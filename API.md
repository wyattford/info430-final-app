# API reference

Every endpoint the server offers. The website in `web/src/` calls these with `fetch` (through
`web/src/lib/api.js`); the server runs the query and answers with JSON. The browser never talks to the database.

**Keep this file up to date:** when a route is added or changed, change it here in the same commit.

| Method | Path | Sign-in | What it does |
|---|---|---|---|
| GET | [`/api/listings`](#get-apilistings) | no | Search listings, with filters, sorting and pages |
| GET | [`/api/listings/filters`](#get-apilistingsfilters) | no | Every option the search filters accept |
| GET | [`/api/listings/:id`](#get-apilistingsid) | no | Everything about one listing (for the stay page) |
| GET | [`/api/listings/:id/availability`](#get-apilistingsidavailabilityfromto) | no | Booked nights of a listing, for a calendar |
| POST | [`/api/auth/register`](#post-apiauthregister) | no | Create an account and sign in |
| POST | [`/api/auth/login`](#post-apiauthlogin) | no | Sign in |
| POST | [`/api/auth/logout`](#post-apiauthlogout) | no | Sign out of this browser |
| POST | [`/api/auth/logout-all`](#post-apiauthlogout-all) | yes | Sign out everywhere |
| GET | [`/api/me`](#get-apime) | yes | Your account |
| PATCH | [`/api/me`](#patch-apime) | yes | Change your name or email |
| POST | [`/api/me/password`](#post-apimepassword) | yes | Change your password |
| GET | [`/api/me/sessions`](#get-apimesessions) | yes | Where you're signed in |
| DELETE | [`/api/me`](#delete-apime) | yes | Close your account (nothing is deleted) |
| GET | [`/api/me/bookmarks`](#get-apimebookmarks) | yes | Your saved stays |
| PUT | [`/api/me/bookmarks/:listingId`](#put-apimebookmarkslistingid) | yes | Save a stay |
| DELETE | [`/api/me/bookmarks/:listingId`](#delete-apimebookmarkslistingid) | yes | Remove a saved stay |
| POST | [`/api/me/bookings`](#post-apimebookings) | yes | Book a stay |
| GET | [`/api/me/bookings`](#get-apimebookings) | yes | Your bookings, upcoming first |
| GET | [`/api/me/bookings/:id`](#get-apimebookingsid) | yes | One of your bookings |
| POST | [`/api/me/bookings/:id/cancel`](#post-apimebookingsidcancel) | yes | Cancel a booking before check-in |
| GET | [`/api/host/listings`](#get-apihostlistings) | host | Your listings, with upcoming bookings |
| GET | [`/api/host/bookings`](#get-apihostbookings) | host | Bookings at your listings |
| GET | [`/api/host/bookings/:id`](#get-apihostbookingsid) | host | One booking at your listings |
| POST | [`/api/host/bookings/:id/cancel`](#post-apihostbookingsidcancel) | host | Cancel a guest's booking before check-in |
| GET | [`/api/bookings/:id/messages`](#get-apibookingsidmessagesafter) | guest or host of the booking | A booking's message thread |
| POST | [`/api/bookings/:id/messages`](#post-apibookingsidmessages) | guest or host of the booking | Send a message |
| POST | [`/api/bookings/:id/messages/read`](#post-apibookingsidmessagesread) | guest or host of the booking | Mark the other side's messages read |
| GET | [`/api/me/messages`](#get-apimemessages) | yes | Your inbox: all your threads |

## Rules for every request

- **Signing in uses a cookie.** Register or log in, and the server sets an `sid` cookie holding a random
  session token. The browser sends it back by itself on every request to the same site, so the page
  never handles the token (and can't: the cookie is HttpOnly). A session ends after 7 days without use.
- **Changes must be sent as JSON.** POST, PUT, PATCH and DELETE requests need the header
  `Content-Type: application/json`, even with nothing to send (then send `{}`). Without it the server
  answers `415`. This, together with the cookie's SameSite setting, stops other websites from making
  requests in a user's name.
- **Errors** always look like `{ "error": "A sentence you can show the user." }`, with these status codes:

  | Code | Meaning |
  |---|---|
  | 400 | Bad input (the message says what's wrong) |
  | 401 | Not signed in, or a wrong password |
  | 403 | Signed in but not allowed: a host endpoint without a host account, or booking your own listing |
  | 404 | No such listing, bookmark, booking or route |
  | 409 | A conflict: those dates are already booked, that email already has an account, the booking can't be cancelled, or the conversation is closed |
  | 415 | Body not sent as JSON |
  | 423 | Account locked after 5 failed sign-ins (for 15 minutes) |
  | 500 | Server or database error; details are in the server terminal |

- **Ids are strings.** `user_id`, `_id` and other ids are big numbers in the database, so they come back
  as strings (`"4069429"`). Prices and scores are plain numbers. Prices are in the listing's local
  currency (USD in the US, EUR in Porto, and so on); there is no currency field.
- **Nothing is ever deleted.** Accounts, bookings and messages stay in the database for good (it
  refuses to delete them). Closing an account marks it closed; cancelling a booking marks it
  cancelled. The only things that really go away are sign-in sessions and bookmarks you remove.
- **Dates** are ISO strings in UTC, like `"2026-12-10T18:03:45.035Z"`. Booking and availability
  dates are plain days instead, `"2027-01-10"`, both when you send them and when they come back.

A sign-in call from the page looks like this:

```js
const res = await fetch('/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password })
});
const data = await res.json();
if (!res.ok) showError(data.error);
```

---

## Listings

### GET /api/listings

Search listings. Every option is optional and they all combine (a listing must match all of them).
With no options at all, it pages through every listing. An option the search doesn't know is a `400`,
so typos show up instead of being silently ignored.

**Multi-select options are repeated**, one value per copy, not comma-separated (some amenity names
contain commas or slashes):
`?room_type=Private%20room&room_type=Shared%20room&amenity=Wifi&amenity=Kitchen`.
In JavaScript, `URLSearchParams` does this with `params.append('amenity', name)` for each one.
Take the exact values from [`GET /api/listings/filters`](#get-apilistingsfilters).

| Option | Example | Matches listings that... |
|---|---|---|
| `q` | `q=Porto` | have this text in their city, neighborhood or country (ignoring case) |
| `market` | `market=Barcelona` | are in this city (one value) |
| `country` | `country=Spain` | are in this country (one value) |
| `room_type` | `room_type=Private room` | have **any** of the chosen room types |
| `property_type` | `property_type=Loft` | are **any** of the chosen property types |
| `amenity` | `amenity=Wifi` | have **all** of the chosen amenities (up to 30) |
| `min_accommodates` | `min_accommodates=4` | sleep at least this many guests |
| `min_beds` | `min_beds=2` | have at least this many beds |
| `min_price`, `max_price` | `min_price=40&max_price=150` | cost this much per night or more / or less (needs `market` or `country`, see below) |
| `superhost` | `superhost=true` | have a superhost (`true`) or don't (`false`) |
| `check_in`, `check_out` | `check_in=2027-01-10&check_out=2027-01-13` | are free for those nights, and allow a stay that long (see below) |

| Option | Values | Default |
|---|---|---|
| `sort` | `reviews` (most reviewed first), `price_asc`, `price_desc`, `rating` (highest first, unrated last) | `reviews` |
| `page` | 1 and up | 1 |
| `limit` | results per page, 1 to 100 | 24 |

**Price needs one currency.** Each listing's price is in its own country's currency (`currency` in
every result), so `min_price`/`max_price` need a `country` or a `market` that uses one currency.
Without one, or with a market that mixes currencies like `Other (International)`, the answer is
`400`. (Sorting by price works anywhere, but only makes sense within one currency too.)

**Dates** follow the booking rules: send both or neither, `check_in` from today up to 2 years ahead,
`check_out` after it. A listing is left out if a confirmed booking takes any of those nights, or if
the stay is shorter than its `minimum_nights` or longer than its `maximum_nights`.

```
GET /api/listings?market=Porto&room_type=Private%20room&amenity=Wifi&amenity=Kitchen&max_price=40&sort=rating&limit=2
```
```json
{
  "query": "",
  "total": 51,
  "page": 1,
  "limit": 2,
  "pages": 26,
  "sort": "rating",
  "listings": [
    {
      "_id": "5008643",
      "name": "BEST of Nature:Porto City Park/ocean of Matosinhos",
      "listing_url": "https://www.airbnb.com/rooms/5008643",
      "room_type": "Private room",
      "property_type": "Apartment",
      "photo": "https://a0.muscache.com/im/pictures/3bb89c31-328f-4bf0-aae8-06c7ad5ec8bf.jpg?aki_policy=large",
      "price": 25,
      "currency": "EUR",
      "accommodates": 2,
      "bedrooms": 1,
      "beds": 1,
      "rating": 100,
      "reviews": 42,
      "superhost": true,
      "city": "Porto",
      "neighborhood": "Matosinhos e Leça da Palmeira",
      "country": "Portugal",
      "country_code": "PT"
    }
  ]
}
```

- `total` counts every match; `listings` holds one page of them. `pages` is how many pages there
  are; asking for a page past the end gives an empty `listings`.
- `rating` is 0 to 100, or `null` for a listing with no scored reviews. `beds` and `bedrooms` can be
  `null` when the host left them empty.
- `currency` is worked out from the country (the data has none): USD, AUD, BRL, CAD, HKD, EUR or TRY.
  The 19 listings in China are in the Hong Kong market and count as HKD.

Errors: `400` with a message saying which option is wrong, for example
"Unknown search option: room_typ.", "Prices are in each country's own currency. Pick a country or
market to filter by price." or "check_in can't be in the past."

### GET /api/listings/filters

Every value the search options accept, with how many listings have each, so the page can build its
controls without hard-coding anything. Lists are sorted most common first (countries and markets
A to Z).

```json
{
  "amenities": [
    { "name": "Wifi", "count": 5303 },
    { "name": "Essentials", "count": 5048 }
  ],
  "room_types": [
    { "name": "Entire home/apt", "count": 3489 },
    { "name": "Private room", "count": 1983 },
    { "name": "Shared room", "count": 83 }
  ],
  "property_types": [
    { "name": "Apartment", "count": 3626 },
    { "name": "House", "count": 606 }
  ],
  "countries": [
    { "name": "Australia", "country_code": "AU", "currency": "AUD", "count": 610, "min_price": 14, "max_price": 2356 }
  ],
  "markets": [
    { "name": "Hong Kong", "count": 619, "countries": ["China", "Hong Kong"], "currency": "HKD", "min_price": 79, "max_price": 11681 },
    { "name": "Other (International)", "count": 4, "countries": ["Brazil", "Portugal", "Turkey"], "currency": null, "min_price": null, "max_price": null }
  ],
  "max_accommodates": 16,
  "max_beds": 25,
  "superhost": [true, false],
  "sorts": ["reviews", "price_asc", "price_desc", "rating"],
  "default_sort": "reviews",
  "default_limit": 24,
  "max_limit": 100
}
```

(Shortened: there are 185 amenities, 36 property types, 9 countries and 14 markets.)
A market with `"currency": null` mixes currencies, so the page should not offer a price filter for
it on its own. `min_price`/`max_price` give the range for a price slider in that currency.

### GET /api/listings/:id

Everything the stay page needs about one listing. No sign-in needed.

```json
{
  "listing": {
    "_id": "4069429",
    "name": "#Private Studio - Waikiki Dream",
    "listing_url": "https://www.airbnb.com/rooms/4069429",
    "photo": "https://a0.muscache.com/im/pictures/...jpg",
    "summary": "...", "space": "...", "description": "...", "neighborhood_overview": "...",
    "notes": "...", "transit": "...", "access": "...", "interaction": "...", "house_rules": "...",
    "property_type": "Condominium", "room_type": "Entire home/apt", "bed_type": "Real Bed",
    "cancellation_policy": "moderate",
    "accommodates": 2, "bedrooms": 0, "beds": 1, "bathrooms": 1,
    "minimum_nights": 1, "maximum_nights": 1125,
    "price": 124, "currency": "USD", "weekly_price": 789, "monthly_price": 2999,
    "security_deposit": null, "cleaning_fee": null, "extra_people": 0, "guests_included": 1,
    "street": "Honolulu, HI, United States", "neighborhood": "Honolulu", "city": "Oahu",
    "country": "United States", "country_code": "US",
    "latitude": 21.28741, "longitude": -157.83386, "is_location_exact": true,
    "availability_30": 3, "availability_365": 260,
    "reviews_count": 533,
    "rating": 95,
    "score_accuracy": 10, "score_cleanliness": 10, "score_checkin": 10,
    "score_communication": 10, "score_location": 10, "score_value": 10,
    "first_review": "2014-09-26T07:00:00.000Z", "last_review": "2019-02-25T08:00:00.000Z",
    "last_scraped": "2019-03-06T08:00:00.000Z",
    "host": {
      "host_id": "21105755", "name": "Dana", "url": "https://www.airbnb.com/users/show/21105755",
      "location": "Honolulu, Hawaii, United States", "about": "Love Hawaii!! ...",
      "response_time": "within an hour", "response_rate": 100,
      "is_superhost": true, "identity_verified": false,
      "listings_count": 1, "picture": "https://a0.muscache.com/im/users/21105755/...jpg"
    },
    "amenities": ["24-hour check-in", "Air conditioning", "Cable TV", "..."],
    "latest_reviews": [
      { "_id": "417029541", "date": "2019-02-25T08:00:00.000Z", "reviewer": "Lisa", "comments": "Dana's place is perfectly situated..." }
    ],
    "bookmarked": null,
    "is_yours": null
  }
}
```

- The text fields (`summary`, `space`, and the rest) and many numbers can be `null` when the host
  left them empty.
- `rating` is 0 to 100; the other `score_` fields are 0 to 10. All are `null` with no scored reviews.
- `amenities` are sorted A to Z. `latest_reviews` holds the 10 newest reviews; `reviews_count` is the
  total.
- `bookmarked` is `true` or `false` when you're signed in, and `null` when you're not.
- `is_yours` is `true` when the signed-in user is this listing's host (hide the Book button: hosts
  can't book their own listings), `false` for anyone else signed in, and `null` when signed out.

Errors: `400` if the id isn't a number, `404` if there is no listing with that id.

---

## Accounts

A `user` in any response has these fields, and nothing else (never a password or session token):

```json
{
  "user_id": "7",
  "email": "ana@uw.edu",
  "display_name": "Ana",
  "created_at": "2026-12-10T18:03:35.248Z",
  "last_login_at": "2026-12-10T18:03:35.248Z",
  "host_id": null,
  "is_host": false
}
```

For a host account, `host_id` is their host's id (like `"97240131"`) and `is_host` is `true`; see
[Hosts](#hosts).

### POST /api/auth/register

Creates an account and signs the user in (sets the cookie).

Send: `{ "email": "ana@uw.edu", "display_name": "Ana", "password": "at least 8 characters" }`

- `email`: a valid address, at most 254 characters. Emails ignore case: `Ana@UW.edu` and `ana@uw.edu`
  are the same account.
- `display_name`: 1 to 80 characters.
- `password`: 8 to 128 characters.

Returns `201` with `{ "user": { ... } }`. Errors: `400` bad input, `409` email already used.

### POST /api/auth/login

Send: `{ "email": "ana@uw.edu", "password": "..." }`

Returns `{ "user": { ... } }` and sets the cookie. Errors: `401` "Email or password is incorrect."
(the same message whether the email exists or not), `423` after 5 wrong passwords in a row, for
15 minutes.

### POST /api/auth/logout

Ends this browser's session and clears the cookie. Fine to call when not signed in.
Send `{}`. Returns `{ "ok": true }`.

### POST /api/auth/logout-all

Ends every session for this user, on every device, including this one.
Send `{}`. Returns `{ "ok": true, "sessions_ended": 3 }`.

### GET /api/me

Returns `{ "user": { ... } }` for whoever is signed in. `401` if nobody is. The page can call this
when it loads to find out whether to show "Sign in" or the user's name.

### PATCH /api/me

Changes the display name, the email, or both. Leave out a field to keep it.

Send: `{ "display_name": "Ana B." }` or `{ "email": "new@uw.edu" }` or both.

Returns `{ "user": { ... } }` with the new values. Errors: `400` bad input or nothing to change,
`409` email already used.

### POST /api/me/password

Send: `{ "current_password": "...", "new_password": "8 to 128 characters" }`

Returns `{ "ok": true, "other_sessions_ended": 2 }`. Changing the password signs out every other
device; this browser stays signed in. Errors: `400` new password too short or long, `401` current
password wrong.

### GET /api/me/sessions

Where you're signed in, most recently used first.

```json
{
  "sessions": [
    {
      "created_at": "2026-12-10T18:03:35.248Z",
      "last_seen_at": "2026-12-10T18:03:35.248Z",
      "expires_at": "2026-12-17T18:03:35.248Z",
      "user_agent": "Mozilla/5.0 ...",
      "current": true
    }
  ]
}
```

`current` is `true` for the browser making the request.

### DELETE /api/me

Closes the account. Nothing is deleted:

- the account is marked closed: it can't sign in any more, and is signed out everywhere;
- its upcoming bookings (check-in after today) are cancelled, with `"cancelled_by": "guest"`;
- its past bookings and all its messages stay, and the hosts it talked to can still read those
  threads, but no one can send in them any more;
- its email is free again, so someone can register a new account with it;
- a host account's link to its host is free again, so the team can link a new account to that host
  (which then sees the host's bookings and threads).

Send: `{ "password": "..." }`. Returns `{ "ok": true, "bookings_cancelled": 1 }` and clears the
cookie. Errors: `401` wrong password. Closing can't be undone through the API.

---

## Bookmarks

All three need a signed-in user, and only ever touch that user's own list.

### GET /api/me/bookmarks

Your saved stays, newest first. Each has the same fields as a search result, plus your note and when
you saved it.

```json
{
  "total": 1,
  "bookmarks": [
    {
      "_id": "4069429",
      "name": "#Private Studio - Waikiki Dream",
      "listing_url": "https://www.airbnb.com/rooms/4069429",
      "room_type": "Entire home/apt",
      "photo": "https://a0.muscache.com/im/pictures/...jpg",
      "price": 124,
      "rating": 95,
      "reviews": 533,
      "city": "Oahu",
      "neighborhood": "Honolulu",
      "country_code": "US",
      "note": "Waikiki trip",
      "saved_at": "2026-12-10T18:03:45.035Z"
    }
  ]
}
```

### PUT /api/me/bookmarks/:listingId

Saves a stay. Send `{}`, or `{ "note": "Waikiki trip" }` to add a note (at most 500 characters).

- Saving a stay that's already saved is fine; it is still saved once.
- With a `note` in the body, it replaces the old note (`""` or `null` clears it). With no `note`,
  an existing note is kept.

Returns `201` when newly saved, `200` when it was already saved:

```json
{ "bookmark": { "_id": "4069429", "note": "Waikiki trip", "saved_at": "2026-12-10T18:03:45.035Z" } }
```

Errors: `400` id not a number or bad note, `404` no listing with that id.

### DELETE /api/me/bookmarks/:listingId

Removes a stay from your list. Send `{}`. Returns `{ "ok": true }`.
Errors: `400` id not a number, `404` that stay isn't in your bookmarks.

---

## Bookings

**No double bookings, enforced by the database.** Postgres refuses any confirmed booking that shares
a night with another confirmed booking of the same listing (the `bookings_no_overlap` constraint in
migration 0003), even when two people book at the same moment. The loser gets `409`.

A stay covers the nights from `check_in` up to, but not including, `check_out`. So a stay of
Jan 10 to Jan 13 is 3 nights, and someone else can check in on Jan 13. "Today" is the database
server's date.

The data has no real calendar: every night is open until someone books it in this app.
Prices are in the listing's local currency, like `price` everywhere else.

### GET /api/listings/:id/availability?from=&to=

The confirmed bookings that touch the nights from `from` up to `to`, plus the listing's rules for a
booking. No sign-in needed, and it never says who booked. Both dates are optional: `from` defaults
to today and `to` to a year after `from`. At most 366 days at a time.

```
GET /api/listings/2991893/availability?from=2027-01-01&to=2027-04-01
```
```json
{
  "listing_id": "2991893",
  "minimum_nights": 2,
  "maximum_nights": 60,
  "accommodates": 5,
  "from": "2027-01-01",
  "to": "2027-04-01",
  "booked": [
    { "check_in": "2027-01-10", "check_out": "2027-01-13" },
    { "check_in": "2027-01-13", "check_out": "2027-01-15" },
    { "check_in": "2027-03-01", "check_out": "2027-03-05" }
  ]
}
```

A night is taken if it is on or after some `check_in` and before that booking's `check_out`.
Errors: `400` bad dates or range too long, `404` no listing with that id.

### POST /api/me/bookings

Send: `{ "listing_id": "2991893", "check_in": "2027-01-10", "check_out": "2027-01-13", "guests": 4 }`

- `guests` is optional (default 1).
- `check_in` must be today or later, and at most 2 years from today.
- The number of nights must be within the listing's `minimum_nights` and `maximum_nights`.
- `guests` must be at most the listing's `accommodates`.

The price is copied from the listing when you book:
`total_price = nights × (nightly_price + extra_guest_fee × guests over guests_included) + cleaning_fee`.

Returns `201`:

```json
{
  "booking": {
    "_id": "1",
    "listing_id": "2991893",
    "check_in": "2027-01-10",
    "check_out": "2027-01-13",
    "nights": 3,
    "guests": 4,
    "status": "confirmed",
    "nightly_price": 75,
    "cleaning_fee": 45,
    "extra_guest_fee": 12,
    "total_price": 342,
    "created_at": "2026-12-10T18:22:13.929Z",
    "cancelled_at": null,
    "cancelled_by": null,
    "listing": {
      "_id": "2991893",
      "name": "Sunny penthouse with Parking",
      "photo": "https://a0.muscache.com/im/pictures/63728522/8d16b8fc_original.jpg?aki_policy=large",
      "room_type": "Entire home/apt",
      "city": "Barcelona",
      "neighborhood": "Eixample",
      "country_code": "ES"
    }
  }
}
```

(That listing includes 2 guests, so 4 guests is 2 extra: 3 × (75 + 12 × 2) + 45 = 342.)

Errors:
- `400` with a message saying which rule failed, for example "This place needs a stay of at least
  2 nights.", "This place sleeps at most 5 guests." or "check_in can't be in the past."
- `403` "You can't book your own listing." (a host booking one of their own listings; hosts can
  book anyone else's).
- `404` no listing with that id.
- `409` "Those dates are already booked. Pick other dates."

### GET /api/me/bookings

Your bookings. Upcoming and current stays come first (soonest first), then past and cancelled
ones (newest first). Each one is a booking as above, plus `"upcoming": true` or `false`.

```json
{ "total": 2, "bookings": [ { "_id": "1", "check_in": "2027-01-10", "...": "...", "upcoming": true } ] }
```

### GET /api/me/bookings/:id

One of your bookings: `{ "booking": { ... } }`. Someone else's booking is a `404`, the same as a
missing one.

### POST /api/me/bookings/:id/cancel

Cancels a confirmed booking whose check-in is after today. Send `{}`. Returns
`{ "booking": { ... } }` with `"status": "cancelled"`, `cancelled_at` set and `"cancelled_by": "guest"`.
The nights are free to book again; the booking stays in your list. If the host cancelled your
booking instead, it shows `"cancelled_by": "host"`.

Errors: `404` no booking with that id (or not yours), `409` already cancelled, or check-in is
today or past.

---

## Hosts

A host is a normal user whose account is linked to a host from the Airbnb data (`users.host_id`,
migration 0004). Their listings are the listings with that `host_id`. A host can still book other
hosts' places as a guest (their own trips are at `/api/me/bookings`), but not their own listings.

**There is no endpoint to become a host:** nothing in the data proves who owns a host profile, so
the team links demo accounts by hand. Register the account normally, then:

```sql
UPDATE users SET host_id = 97240131 WHERE email = 'demo-host@example.com';
```

Each host can be linked to one account. Hosts with the most listings: 97240131 (Jov, 18),
12243051 (Sonder, 11), 4459553 (Eva&Jacques, 9), 38459934 (Alejandro, 9). Jov's listings need
stays of 29 nights or more.

All four endpoints below need a host account: `401` when signed out, `403` "This needs a host
account." for other users. A host only ever sees bookings at their own listings; one at someone
else's listing is a `404`, the same as a missing one. **Guests appear by display name only**: hosts
never see a guest's email.

### GET /api/host/listings

Your listings, most reviewed first, with the same card fields as search plus how many upcoming
bookings each has and the next check-in.

```json
{
  "total": 18,
  "listings": [
    {
      "_id": "30258594",
      "name": "SALE === SALE === SALE room for 1 person",
      "listing_url": "https://www.airbnb.com/rooms/30258594",
      "room_type": "Private room",
      "property_type": "Apartment",
      "photo": "https://a0.muscache.com/im/pictures/3f811814-36f0-4af9-bc75-2eb9dd4c052a.jpg?aki_policy=large",
      "price": 110,
      "currency": "HKD",
      "accommodates": 1,
      "beds": 1,
      "rating": 100,
      "reviews": 1,
      "city": "Hong Kong",
      "neighborhood": "Wan Chai",
      "country_code": "HK",
      "upcoming_bookings": 1,
      "next_check_in": "2027-04-01"
    }
  ]
}
```

"Upcoming" means confirmed and not yet checked out, so a stay in progress counts.
`next_check_in` is `null` when there are none.

### GET /api/host/bookings

Bookings at your listings. Upcoming and current stays first (soonest first), then past and
cancelled ones (newest check-in first). Every option is optional:

| Option | Values |
|---|---|
| `listing_id` | only bookings at this listing |
| `status` | `confirmed` or `cancelled` |
| `when` | `upcoming` (confirmed, not yet checked out) or `past` (checked out) |
| `page`, `limit` | as in search: page 1 and up, 1 to 100 per page, default 24 |

```json
{
  "total": 2,
  "page": 1,
  "limit": 24,
  "pages": 1,
  "bookings": [
    {
      "_id": "54",
      "listing_id": "30258594",
      "check_in": "2027-04-01",
      "check_out": "2027-05-01",
      "nights": 30,
      "guests": 1,
      "status": "confirmed",
      "nightly_price": 110,
      "cleaning_fee": 0,
      "extra_guest_fee": 0,
      "total_price": 3300,
      "created_at": "2026-12-10T19:40:12.120Z",
      "cancelled_at": null,
      "cancelled_by": null,
      "listing": { "_id": "30258594", "name": "SALE === SALE === SALE room for 1 person", "photo": "https://a0.muscache.com/im/pictures/3f811814-36f0-4af9-bc75-2eb9dd4c052a.jpg?aki_policy=large", "room_type": "Private room", "city": "Hong Kong", "neighborhood": "Wan Chai", "country_code": "HK" },
      "guest": { "display_name": "Ana" },
      "upcoming": true
    }
  ]
}
```

Errors: `400` for a bad or unknown option, for example "Unknown option: listing." or "status must
be confirmed or cancelled."

### GET /api/host/bookings/:id

One booking at your listings, in the same shape: `{ "booking": { ... } }`. `404` if there is no
such booking at your listings.

### POST /api/host/bookings/:id/cancel

Cancels a guest's booking at your listing. Same rule as a guest cancelling: only a confirmed
booking, and only before its check-in day. Send `{}`. Returns `{ "booking": { ... } }` with
`"status": "cancelled"` and `"cancelled_by": "host"`; the guest sees the same. The nights are free
to book again.

Errors: `404` no booking with that id at your listings, `409` already cancelled, or check-in is
today or past.

---

## Messages

Each booking has one message thread, between its guest and the host of its listing. Who you are
in a thread comes only from your session: you are its **guest** if the booking is yours, its
**host** if the listing is yours. Anyone else gets `404` "No booking with that id for you.", the
same as a missing booking.

**A thread is open** (`can_send: true`) while its booking is confirmed, it is at most **30 days
after check-out**, and the guest's account is open. Otherwise it is closed: both sides can still
read it, nobody can send. Both the guest and the host can write first.

Messages can't be edited or deleted (the database refuses). There is no live push: to pick up new
messages, the page asks again every few seconds with `?after=` the last message id it has.

### GET /api/bookings/:id/messages?after=

The thread, oldest first. `after` is optional: only messages with a higher id come back.

```json
{
  "booking_id": "63",
  "your_role": "guest",
  "can_send": true,
  "status": "confirmed",
  "check_in": "2027-04-01",
  "check_out": "2027-04-04",
  "open_until": "2027-05-04",
  "guest_account_closed": false,
  "with_name": "Eva&Jacques",
  "listing": { "_id": "17742384", "name": "2295 - AB Aragó Apartment2-D - Sleek Apartment with a Communal Terrace in Eixample", "photo": "https://a0.muscache.com/im/pictures/41c29556-c9c5-4843-ac90-12ba5131f0b7.jpg?aki_policy=large", "room_type": "Entire home/apt", "city": "Barcelona", "neighborhood": "La Nova Esquerra de l'Eixample", "country_code": "ES" },
  "messages": [
    { "_id": "3", "sender_role": "guest", "mine": true, "body": "Hi! What time is check-in?", "created_at": "2026-12-10T19:24:02.871Z", "read_at": "2026-12-10T19:24:03.120Z" },
    { "_id": "4", "sender_role": "host", "mine": false, "body": "Any time after 3pm.", "created_at": "2026-12-10T19:24:02.903Z", "read_at": null }
  ]
}
```

- `with_name` is the other side: the host's name from the Airbnb data when you are the guest, the
  guest's display name when you are the host. Hosts never see a guest's email.
- `mine` is `true` for messages you sent. `read_at` is when the other side read it (`null` = not yet).
- `open_until` is the last day messages can be sent (check-out + 30 days), if the booking stays
  confirmed.

Errors: `400` bad booking id or `after`, `401` not signed in, `404` not your booking.

### POST /api/bookings/:id/messages

Send: `{ "body": "Hi! What time is check-in?" }`. Spaces at the start and end are trimmed; the rest
must be 1 to 2000 characters.

Returns `201`:

```json
{ "message": { "_id": "3", "sender_role": "guest", "mine": true, "body": "Hi! What time is check-in?", "created_at": "2026-12-10T19:24:02.871Z", "read_at": null } }
```

The check (you are in this booking, and its thread is open) and the save are one SQL statement.

Errors:
- `400` "Write a message first." or "A message can be at most 2000 characters."
- `404` not your booking.
- `409` "This conversation is closed: this booking was cancelled." (or "...: it has been more than
  30 days since check-out." or "...: the guest closed their account.")

### POST /api/bookings/:id/messages/read

Marks every unread message from the other side as read. Send `{}`. Works on closed threads too.
Returns `{ "ok": true, "marked_read": 1 }`. Errors: `404` not your booking.

### GET /api/me/messages

Your inbox: every thread with at least one message, whether you are its guest or its host,
newest activity first. `unread` counts the other side's messages you haven't marked read.

```json
{
  "total": 2,
  "unread": 1,
  "threads": [
    {
      "booking_id": "63",
      "your_role": "guest",
      "can_send": true,
      "status": "confirmed",
      "check_in": "2027-04-01",
      "check_out": "2027-04-04",
      "with_name": "Eva&Jacques",
      "listing": { "_id": "17742384", "...": "..." },
      "last_message": { "_id": "4", "sender_role": "host", "mine": false, "body": "Any time after 3pm.", "created_at": "2026-12-10T19:24:02.903Z" },
      "unread": 1
    }
  ]
}
```
