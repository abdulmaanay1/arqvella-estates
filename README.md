# Arqvella Estates CMS

A professional luxury real estate website and custom Node.js content-management system. It preserves the architectural landing-page design and includes a complete property discovery, viewing appointment, and reservation checkout workflow. Brand and sample properties are original portfolio concepts; photographs are licensed illustrative assets, not live inventory.

## Project responsibilities

- Brand identity and custom architectural monogram, responsive UI/UX, cinematic motion, real architectural photography.
- Multi-page public website: home, properties, property details, communities, about, journal, contact, and CMS-created pages.
- Search, buy/rent, area/type/budget/bedroom/keyword filters, saved properties, three-property comparison.
- Secure, separate administration: property CRUD/draft/publish/archive, page CRUD and SEO metadata, home section copy and image editor with visibility/order, media uploads, logo/favicon and theme colours, contact settings, site indexability, sitemap and OG metadata.
- Viewing requests, Dubai-time availability and conflict protection, booking management, deposit and service fee configuration, reservation requests, server-calculated prices and checkout status.
- SMTP credentials encrypted at rest, authenticated connection and test email, notification settings; GA4 and Meta Pixel IDs with visitor consent; optional Stripe hosted Checkout and signed, matched webhook processing.
- Persistent local storage, authenticated exports, admin audit log, strict session cookies, CSRF, input validation, login/request rate limits; no secrets or runtime records in source.

## Install and run the full CMS

Requires Node.js **20.18.1+ or 22+** and persistent server storage.

```bash
npm ci
cp .env.example .env
# Edit .env privately: ADMIN_EMAIL, ADMIN_PASSWORD (12+ characters), CMS_SECRET, APP_BASE_URL.
npm start
```

Generate a strong random secret on your own server using `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
Set a unique strong admin password and real admin email in the hosting environment. Never commit the configured .env. In hosting control panels, set the same variables in the app's private environment settings, and set the startup file to server.mjs. Open `http://localhost:3000` locally (or your deployed origin). Visit `/admin/` directly to sign in; the dashboard is not linked from the public landing page.

The admin is disabled without ADMIN_EMAIL and a password at least 12 characters long. No default credentials are included. Set APP_BASE_URL to the actual HTTPS origin for production so secure cookies and Stripe return URLs use the correct host. If DATA_DIR is omitted, private runtime files are stored in data/ on the Node app. Use a persistent, non-public volume with restricted file permissions and backups. The included JSON store uses atomic writes and serialized single-process transactions; for horizontally scaled/multi-instance production migrate to a shared transactional database and shared session store.

## Management workflow

1. Sign in to /admin/. Create/update properties, set their publishing status and reservation deposit. Upload JPG/PNG/WebP under 5 MB in Media Library, then select them as listing images, logo and favicon.
2. Edit homepage copy/images and section order/visibility in Homepage Editor. Configure page metadata/keywords/social share image and indexing under Pages & SEO. Create additional pages and add to navigation. Set site origin, brand, colours and contact details in Brand & Appearance.
3. Under Pricing & Booking set deposit %, service fee, Dubai-local available viewing slots and booking horizon. Public visitors can submit a viewing for a chosen property/date/time; pending and confirmed appointments block conflicting slots. Review and confirm/decline/cancel in Viewings. Reservation requests calculate full price, deposit, fee and balance server-side; review in Reservations. These are requests, not completed property sales.
4. Configure SMTP hostname, port, TLS, username/password, sender and notification recipient in Pixels & SMTP, save and explicitly test. Enable live notifications only with verified credentials. The password is encrypted with CMS_SECRET (or the generated private secret file). Do not share or commit the runtime directory. GA4 and Meta Pixel IDs are optional and scripts load only after visitor consent; analytics events do not include customer contact fields.
5. **Payments:** Set private environment STRIPE_SECRET_KEY (test mode first), STRIPE_WEBHOOK_SECRET, APP_BASE_URL, and PAYMENTS_ENABLED=true. Add a Stripe webhook for /api/stripe/webhook (checkout.session.completed and checkout.session.async_payment_succeeded) with its correct signing secret. Enable Stripe in pricing settings, then turn off portfolio/demo mode only with genuine inventory, policies and verified merchant setup. Live processing also requires PAYMENTS_LIVE=true and HTTPS with a live secret. Checkout is for the server-computed reservation deposit/service fee; payment status changes only after verified matching Stripe events. No card data is stored. Test with Stripe's test credentials before enabling real payments. Fees, deposits, refund policy and property transaction requirements need owner configuration and local professional review.
6. Review Enquiries, Viewings, Reservations and Activity in admin. Export an authenticated backup and keep it private; the export excludes SMTP secrets.

## Preview, tests and deployment

```bash
npm test
npm run build
```

The static `dist/` output includes the public landing page, standalone public pages and listing details for the portfolio. **Static preview intentionally does not host the admin, databases, SMTP or Stripe.** Its viewing and checkout forms demonstrate the flow without transmitting information or booking real property. Deploy the Node application to a Node-compatible host for persistent CMS, appointments, checkout, editing and integrations. The default Node portfolio mode stores test requests in the admin for testing and blocks outgoing customer email and payment. Before a real launch, replace all fictional inventory and details with verified listings; set actual site origin, legal terms, consent/privacy notice, indexing, credentials, monitoring, security review, persistent storage and regular backups.

See PHOTOGRAPHY.md for licensed image sources and font credits. No actual property, transaction, agency endorsement or live merchant credentials are supplied. The custom CMS is scoped to this real estate website's features, not a general-purpose WordPress plugin ecosystem.

## Desktop landing-page preview

![Arqvella desktop hero](docs/desktop-hero.jpg)

[View the complete public landing-page screenshot](docs/full-page.jpg).
