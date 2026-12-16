# Technologist Academy Node Service Template

David is the best mentor.

A starter repository for building Node.js HTTP services in the Technologist Academy.

It gives you a working Express service with TypeScript and a production build already wired together, so you can start writing features. Out of the box it exposes a single `GET /health` endpoint that reports service status and uptime.

## Requirements

| Tool | Version | Notes |
| --- | --- | --- |
| [nvm](https://github.com/nvm-sh/nvm) | latest | Required. Manages your Node version per project. |
| Node.js | 22 | Pinned in [.nvmrc](.nvmrc). Install it with nvm, not with a system installer. |
| npm | 10+ | Ships with Node 22. |

Install nvm, then from the repository root run:

```sh
nvm install   # reads .nvmrc and installs Node 22
nvm use       # switches this shell to Node 22
```

Run `nvm use` every time you open a new terminal in this project, or configure your shell to do it automatically. Using a different Node version may cause confusing build failures.

Verify you are on the right version:

```sh
node -v   # should print v22.x.x
```

## Quick start

```sh
nvm use
npm ci             # install exact dependency versions from package-lock.json
printf 'PORT=3000\n' > .env
npm run dev        # start the service with hot reload
```

Then in another terminal:

```sh
curl http://localhost:3000/health
# {"status":"ok","uptime":1.234}
```

Use `npm ci` rather than `npm install`. It installs the exact versions recorded in `package-lock.json`, so everyone on the team runs identical dependencies. Use `npm install` only when you are deliberately adding or upgrading a package.

## Making it your own

After clicking **Use this template** on GitHub and creating your own repository:

1. Clone your new repository and run the quick start steps above.
2. Update the identity fields in [package.json](package.json):
   - `name` — your service name in kebab-case, e.g. `booking-service`
   - `description` — one line describing what your service does
   - `author` and `license`
   - `version` — reset to `0.1.0` if you prefer to start fresh
3. Replace this README with documentation for your own service.
4. Set `PORT` in your local `.env` if your service should use a different port, and keep it in sync with the URL in this README.
5. Delete or replace the sample `/health` route once you have real endpoints — though keeping a health check is good practice for deployments.

Never commit your `.env` file. It is listed in [.gitignore](.gitignore). The quick-start command creates it with `PORT=3000`, matching the example URL.

## Scripts

| Script | Command | What it does |
| --- | --- | --- |
| `npm run dev` | `tsx watch src/index.ts` | Runs the service from TypeScript source and restarts on file changes. Use this while developing. |
| `npm run format` | `biome format --write src` | Formats application source files. |
| `npm run format:check` | `biome format src` | Fails if any source file is not formatted, without changing files. CI runs this. |
| `npm run lint` | `biome lint src` | Lints application source files. |
| `npm run typecheck` | `tsc` | Checks types without emitting files. |
| `npm test` | `vitest run` | Runs automated tests in `src/tests/`, grouped by controllers, services and utilities. Browser tests in `e2e/` are not included. |
| `npm run build` | `tsc` then `esbuild` | Type-checks, then bundles the service into `dist/index.js` for production. |
| `npm start` | `node dist/index.js` | Runs the built output. Requires `npm run build` first. |
Before pushing, run `npm run format`, `npm run format:check`, `npm run lint`, `npm run typecheck`, and `npm run build`.

## Docker Compose CI

CI runs `lint-test` -> `e2e` -> `build` -> `docker-compose`, with each job requiring
the previous job to succeed. The `e2e` job dispatches the pushed or PR merge
commit to the test harness and waits for that exact run. It exposes a `result`
output (`pass` or `fail`) and links the harness run in its job summary. Build
only starts on `pass`; failed, cancelled, or timed-out harness runs block Build
and Docker Compose. The wait is capped at 40 minutes, including queue time.
The `build` job type-checks and bundles the frontend.

The shared PR comment and its Actions job summary show frontend and Playwright
pass/fail/skipped totals and frontend source line coverage. Coverage includes
`src/**/*.ts`, excluding `src/tests/**`. PRs compare coverage against a
separate run of the base commit. Playwright flaky tests count as passed and are
also listed separately; unavailable reports are labelled. The harness reporting
changes must be merged to its default branch before it can supply the totals.

Configure the frontend's `E2E_DISPATCH_TOKEN` Actions secret as a fine-grained
PAT with **Contents: read and write** and **Actions: read** on the test harness
repository. The harness's `.github/workflows/ci.yml` must be on its default
branch with the `request_id`-based `run-name` before enabling this gate.
PR runs require the secret, so fork PRs without access to it fail the gate.
Non-main branch pushes still run the standalone dispatch-and-wait workflow;
main pushes and PRs use it as a reusable CI job.

After the `build` job succeeds, the `docker-compose` job checks out both
repositories into sibling folders, builds the backend bundle, and runs the
backend repository's Compose configuration. Compose builds the frontend from
this checkout. The job checks frontend health and cleans up containers and
volumes afterward.

`JWT_SECRET` and `COOKIE_SECRET` Actions secrets are optional. If either is empty,
the job generates a random, disposable signing key for that variable before
starting Compose and masks it in the logs. Configured values are preserved;
use dedicated CI values of at least 32 bytes, never production secrets.

If the backend repository is private, configure
`BACKEND_REPO_TOKEN` with read-only Contents access to the backend repository.
Secrets are normally unavailable to workflows triggered by fork pull requests.
Generated signing keys do not grant repository access: without checkout
credentials, a private backend checkout will still fail.

## Registration integration

The server-handled `/register` form includes the session CSRF token. Validation,
existing-account, service and automatic sign-in errors use the single `form-error`
alert above the form; all three inputs reference this shared error element.
Registration passwords must be between 8 and 16 characters inclusive and match
the confirmation. The server validates these rules before calling the account service.
The frontend
checks `POST {CUSTOMER_ACCOUNT_SERVICE_URL}/auth/unique-email`, reading the
`unique` boolean from its HTTP 200 response, then sends `{ email, password }` to
`POST {CUSTOMER_ACCOUNT_SERVICE_URL}/api/v1/auth/register`.
The backend accepts registration with HTTP 202 and a message, not a customer ID.
Duplicate emails return HTTP 409, including conflicts detected during creation
after the preliminary uniqueness check. The frontend preserves this status and
shows the same generic error as invalid emails, invalid password lengths and
password-confirmation mismatches: "Email or password is incorrect. Please try again."
Duplicate responses retain HTTP 409, while validation errors return HTTP 401;
matching the wording does not make these responses indistinguishable.
Duplicates do not trigger automatic sign-in or a success redirect.
Success signs the visitor in and redirects to `/register/details`. This optional
step collects first name, surname, two address lines and postcode. "Save and
continue" saves the details and redirects to `/home`; "Skip for now" goes to
`/home` without saving anything. All five fields are optional.

The details page also reads the existing security questions from
`GET /account/security-questions` into an optional dropdown. An optional answer
requires a selected question. Blank or whitespace-only answers omit both
security fields from the update, even if a question was selected. Nonblank
answers are trimmed and stored as Argon2 hashes by the backend, alongside the
selected question ID. Question text stays in the existing question table.
Answers are masked, never prefilled after an error, and must be re-entered.
Question-loading failures are displayed explicitly while skipping remains
available.

The details page is a registration step, not a profile editor. A signed
browser-state marker, bound to a hash of the verified access token, is set only
after registration and automatic sign-in. Both viewing and submitting the form
require that marker. Successful saving or the CSRF-protected skip submission
clears it before redirecting home. Ordinary sign-in does not enable onboarding.
Validation and service failures keep the step available for retry or skip.
This frontend-only progress marker expires after two hours. It is not a durable
one-time completion record: replaying a previously captured, valid state cookie
and its matching access token can reopen the step until expiry. Strict replay
prevention would require a backend-persisted completion marker.

If automatic sign-in fails after registration, the signed browser-state cookie keeps
the newly registered email. A later successful sign-in to that same email
resumes the details step. Signing in to a different account does not enable
onboarding, and successful sign-in replaces the recovery marker. Already
completed or skipped onboarding is not reopened by ordinary sign-in.

The backend access token returned by credential verification is retained in an
HttpOnly browser-session cookie and authenticates `PUT /account/details`. Profile updates
never trust a customer ID submitted by the browser. The form includes a CSRF
token and displays validation or service errors without discarding entered
values. Registration does not promise a verification email.

## Admin product editing

Admins and customers browse the same `/products` page, with the same search
and category-filter controls. Customers see only visible, published,
non-deleted products. Admins also see non-deleted drafts, labelled "Draft",
including draft-only category choices. Draft detail pages are admin-only.
Selecting a product opens its customer-facing detail page for everyone.
Only signed-in admins see the "Edit product" link on that page, which opens
the protected editor. Customers cannot access editing directly.
The editor supports name, description, price, stock, weight, publication,
categories and image management. Customer preview uses the same product
article as the customer detail page; switching views never saves or purchases.
Publication is one required radio choice: "Visible to customers" or "Draft".
The server derives complementary `visible`/`draft` flags, and the backend
rejects combinations where both are true or both are false. Legacy hidden or
inconsistent records are presented as drafts until saved with one choice.

Saving is CSRF-protected and forwards the verified admin bearer token to
`PUT {API_BASE_URL}/admin/products/:productID`. Loading uses the corresponding
admin GET endpoint, including all category/department choices. Deploy the
matching backend changes before using saving. A price is required (0.00 to
99999999.99); changed prices append to price history rather than overwriting it.
The image list combines existing images and new PNG/JPEG/GIF/WebP uploads.
Add images without replacing existing ones, remove any image (including all
images), and use "Move earlier"/"Move later" to set the display order. The first
image is used as the main image and catalogue thumbnail. Keep up to five images
in total; new uploads must total at most 5 MB. Preview and saving use that same
ordered list. Image changes require JavaScript; details can also be saved
without JavaScript, leaving images unchanged.
Validation or API errors keep browser edits available for retry; a successful
save reloads persisted data with a confirmation. Refreshing before saving
discards edits. Backend image storage must be on a persistent volume.

## Project structure

```
.
├── src/
│   ├── index.ts          # entry point: config, server startup, shutdown
│   ├── app.ts            # builds the Express app, configures Nunjucks and registers routes
│   ├── controllers/      # Express routers that handle requests and render views
│   ├── services/         # calls to the backend API (fetching products and their current prices)
│   ├── models/           # TypeScript interfaces describing the backend's JSON responses
│   └── schemas/          # Zod schemas that check backend responses match the models
├── views/                # Nunjucks templates (.njk) rendered by the controllers
│   └── main.njk          # base template: header, burger menu and page blocks; every view extends it
├── .env                  # your local secrets and config (not committed)
├── .env.example          # template listing required env variables
├── .github/              # GitHub configuration
├── .gitignore            # files git should ignore
├── .npmrc                # pins the public npm registry for this project
├── .nvmrc                # the Node version this project uses
├── package.json          # project metadata, scripts and dependencies
├── package-lock.json     # exact dependency versions, committed
└── tsconfig.json         # TypeScript compiler and type-checking options
```

Generated folders — `node_modules/` and `dist/` — are ignored by git and safe to delete and regenerate.

### Why `app.ts` and `index.ts` are separate

[src/app.ts](src/app.ts) creates and configures the Express app but never starts listening. [src/index.ts](src/index.ts) reads configuration and starts the server. Keeping those responsibilities separate makes route registration independent from server startup.

Navigation is visible in normal document flow by default, including the signed-in
logout form. After the menu script initializes successfully, it enables the
slide-out drawer and reveals its open/close controls. Navigation remains usable
if JavaScript is disabled or the menu script cannot load.

The shared drawer makes the header and main content inert while open, keeping
background controls out of keyboard and assistive-technology navigation.
Closing it by its close button, the overlay or Escape restores the regions'
previous inert state before returning focus to the menu toggle.
Tab and Shift+Tab wrap within the open drawer, and the existing slide transitions
respect reduced-motion preferences. "Shop all products" is a single navigation
label without subtitle text.

The burger menu also contains a keyboard-accessible **Dark mode** slider.
Light mode is the default; dark mode uses a `#2B2B38` background and white text,
retaining the `#52dfdd` and `#028aa4` brand accents. The choice is saved in browser
local storage and restored before styles load on each page. If storage is
unavailable, switching still works on the current page and a console warning
explains that the preference could not be saved.

## Adding a new route

Say you want a `GET /bookings` endpoint.

**1. Create the router** in `src/controllers/bookings.ts`:

```ts
import { Router, type Request, type Response } from 'express'

export const bookingsRouter = Router()

bookingsRouter.get('/', (_req: Request, res: Response) => {
  res.json({ bookings: [] })
})
```

**2. Register it** in [src/app.ts](src/app.ts):

```ts
import { bookingsRouter } from './controllers/bookings'

// inside createApp(), before `return app`
app.use('/bookings', bookingsRouter)
```

Imports do not need a `.js` extension — this project is configured for bundler-style module resolution.

**3. Verify:**

```sh
npm run typecheck
npm run build
```

If your route reads a JSON request body, add `app.use(express.json({ limit: '100kb' }))` in `createApp()` before your routes.

## Configuration

Environment variables are loaded from `.env` by [dotenv](https://github.com/motdotla/dotenv) at startup.

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | yes | Port the service listens on. The service exits at startup if it is missing or invalid. |
| `COOKIE_SECRET` | yes in production | At least 32 bytes of random secret material for signing browser-state JWTs. Generate with `openssl rand -hex 32`. Development uses a random process-local key when unset. |
| `API_BASE_URL` | yes | Base URL of the backend API (products, discounts, images and the customer account service). Login calls `POST {url}/auth/verify`. Defaults to `http://localhost:3001`. |

## Login

| Route | Description |
| --- | --- |
| `GET /login`, `POST /login` | Sign-in page and form submission. Locks sign-in after 5 consecutive failed attempts. |
| `POST /logout` | Clears browser authentication and revokes the backend JWT. |
| `GET /account` | Account page, requires sign-in. Signed-out visitors are redirected to `/login?returnTo=...`. |
| `GET /forgot-password` | Placeholder page. |

### JWT authentication

Express sessions and their in-memory store are not used. The backend JWT from
`POST /auth/verify` is required for successful sign-in and stored unchanged in
the `access_token` cookie. JavaScript cannot read it. On each dynamic request
with a token, the frontend calls `GET /auth/session` with `Authorization: Bearer`
to obtain the verified customer ID and access level. The backend validates HS256
signatures, issuer `brilliant-backend`, audience `brilliant-client`, expiry and
revocation. The frontend neither decodes an unverified identity nor needs the
backend's `JWT_SECRET`. Backend-issued JWTs currently expire after 24 hours.

Admin sign-in also uses `/auth/verify`, rather than the unsupported
`/api/v1/auth/admin/login` endpoint. Only verified access level `1` grants admin
access; a company email address alone is insufficient. Customer and admin sign-in
use the same authentication cookie.

MFA challenge flows are not supported. Customer and admin credential responses
may omit the legacy `mfaEnabled` field or set it to `false`. A `true` or malformed
value is rejected as an unsupported backend response, logged and shown as a
sign-in service error (HTTP 503); its token is never installed in a cookie.
Registration automatic sign-in uses the same check. There is no MFA challenge
page, completion endpoint call or retry flow in this frontend.

Both `access_token` and `browser_state` are HttpOnly, SameSite=Lax cookies,
Secure in production, with no `Max-Age` or `Expires`: they are browser-session
cookies, not the old two-hour persistent cookie. Browser session-restore
features can restore these cookies, so closing the browser is not guaranteed
logout. Use the CSRF-protected logout form to revoke the token. All running
frontend instances must share `COOKIE_SECRET`; changing it invalidates CSRF and
registration-progress state, not backend access tokens. Old `connect.sid`
cookies are cleared when encountered, and users must sign in again after
migrating from Express sessions.

Logout calls `POST /auth/logout`. Invalid, expired or revoked tokens clear
authentication and protected pages redirect to sign-in. Validation outages
return HTTP 503 without signing users out, except on `POST /logout` and
`POST /admin/account/logout`. Both logout routes clear local authentication
even if validation or revocation is unavailable and explicitly report that
revocation could not be confirmed. Dynamic responses use `Cache-Control: no-store`. CSRF protection
remains required for every state-changing form, with a new CSRF token on sign-in
and sign-out. No token is stored in localStorage or rendered into HTML.

Responses include a Content Security Policy. Scripts and styles are restricted
to the frontend origin and per-response nonces for existing inline blocks;
framing, plugins, and cross-origin form submissions are blocked. Images may also
load from HTTP(S) or data URLs. Browser connections are limited to the frontend
and the configured `API_BASE_URL` origin, used by email verification.
Helmet also sets `X-Frame-Options: DENY` for older browsers and removes Express's
`X-Powered-By` header. Helmet's HSTS header is disabled because HTTPS termination
may be handled outside this service; deployments using HTTPS should configure
an appropriate HSTS policy at the HTTPS endpoint.

### Home page

`GET /home` requires sign-in and displays up to three visible, published,
non-deleted products from the backend product API, ranked by `salesNo` descending,
then product ID descending for equal sales totals (numeric portions compare
numerically, so ID `10` ranks above `9`). The API must return a non-negative integer
`salesNo` for each product. The selection is made on each page request, with
current prices and product-detail links. Products render on the server
without requiring JavaScript. “View all products” opens `/products`.
Backend failures show an error and a retry link rather than demo products.

### Product detail pages

Each product card links to `GET /products/:productID`. This route freshly requests
`GET /products/:productID` from the backend (a `{ "product": {...} }` response)
and its current price, then renders the shared `views/products/show.njk`
template. It does not reuse the catalogue response. Missing or hidden products
return `404`; backend failures return `502`. A failed price lookup still shows
the product with "Price unavailable". Detail pages are served with `Cache-Control: no-store`.

Products with multiple images show a vertical thumbnail list to the left of the
main image. Clicking a thumbnail (or activating it with Enter or Space) replaces
the main image and marks that thumbnail as selected. Images are sorted by their
non-negative integer `imageOrder`, ascending. The image with `imageOrder: 0`
appears at the top, is selected initially, and is used as the catalogue thumbnail.
If there is no image with order 0, the image with the lowest order is used instead.
Products with one image show it without thumbnails, and products with
no images show "No image available".

Product responses include `categories` (category ID, name, nullable description,
and department ID) and `departments` (department ID, name, nullable description).
Both arrays are validated and retained for catalogue and detail responses.
Detail pages list categories after the description, grouped by `departmentID`
with each department name shown once as a heading. Categories without a matching
department remain visible under "Other categories". When there are no categories,
any departments are shown below the product title. Empty sections are hidden.

The products page includes a category dropdown populated from the products'
categories, deduplicated by category ID and sorted alphabetically by name.
When different IDs have the same name (ignoring case and surrounding whitespace),
their labels include the full category ID, for example `Accessories (ID: c0)`,
including in the selected-category summary. Unique names remain unchanged.
Select a category and press "Filter products" to submit its ID to
`GET /products?category=<categoryID>`. The selection is retained, and all category
options remain available after filtering. "All categories" removes the category
filter while keeping any product-name search; "Clear search" removes both.
A link to a category that is no longer available shows an explicit message.

The frontend forwards nonempty, trimmed `q` (product name) and `category`
(category ID) query parameters to the backend's `GET /products` endpoint.
The backend must implement case-insensitive partial-name matching and combine
both filters when supplied, returning the existing `{ products: [...] }` shape.
This backend filtering contract must be implemented separately: the frontend
does not fall back to local matching if the API ignores the parameters.
For an active search or category filter, a separate unfiltered `GET /products`
request provides all category dropdown options without fetching prices for
that unfiltered catalogue. Prices are fetched only for the search results.

Between the price and description, detail pages show a quantity dropdown from
1 to the available stock (capped at 10) and an "Add to basket" button underneath. Out-of-stock
products show quantity 0 with both controls disabled. The customer form submits
the product ID, selected quantity and CSRF token to `POST /basket/items`;
the basket service uses the verified customer's access token. The admin customer
preview keeps the same controls visually, but its button cannot submit a purchase.

### Product images

The home-page hero uses the first image of the highest-ranked featured product:
highest `salesNo`, then highest product ID for ties. Image ordering uses the
existing ascending `imageOrder` rule. If that product has no usable image, the
hero displays "No image available"; it does not substitute a lower-selling product.

No new backend endpoint is needed. `GET /products` must return the actual
non-negative integer `salesNo` for each product and its `productImages` records
(`imageID`, `productID`, `imageUrl`, and non-negative integer `imageOrder`).
If `salesNo` exists in the database but is absent from the API response, add it
to the backend product query/selection and response mapping. Image URLs must use
the supported `/images/<filename>` path and reference an existing local image
or an image served by the backend. The frontend does not query the database directly.

Local product illustrations live in `public/images/product-1.svg` through
`product-10.svg` and are served at `/images/product-N.svg`. Local files take
precedence; image paths without a matching local file use the backend proxy.
The product-10 image record must reference `/images/product-10.svg` for the
eyeshadow palette, rather than sharing product-9's hammer image.

Both backend product endpoints must include `imageOrder` on every image.
Missing, fractional, or negative orders fail response validation rather than
silently displaying an incorrect image order.

The browser never contacts the backend directly, so `API_BASE_URL` can be an internal-only address. Backend image URLs such as `/images/product-1.svg` are rewritten to the same path on this frontend, and `GET /images/:fileName` fetches the image from the backend on the server and returns it. Only single, plain file names under the backend's `/images/` path are proxied. Faulty product image URLs (including other hosts, unsupported paths, unsafe names and malformed encoding) use `/images/placeholder.svg`, served locally from `public/images/placeholder.svg`. Backend HTTP errors, non-image responses and images exceeding 5 MiB also use this local placeholder, with a warning logged and no recursive backend retry. Unsafe direct proxy requests still return `404`; network errors and failures reading the placeholder are logged by the controller and return `502`.
Run the automated tests with `npm test`. They live under `src/tests/controllers`,
`src/tests/services` and `src/tests/utils`, and use Supertest and Vitest without
requiring a running backend or a local `.env` file.

The server binds to `0.0.0.0` so it is reachable from outside a container. Add any new environment variables to your local `.env` and document them in this section.

## Troubleshooting

**`Cannot find module` or unexpected type errors** — you may be on the wrong Node version. Run `nvm use`, then `rm -rf node_modules && npm ci`.

**`PORT environment variable is not set`** — create a `.env` file in the repository root and add `PORT=3000`.

**`EADDRINUSE`** — another process is already using that port. Stop it, or change `PORT` in `.env`.

**`npm start` fails with a missing file** — run `npm run build` first to generate `dist/`.
