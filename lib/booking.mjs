import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";

/** Business errors include a suitable HTTP status code for the server adapter. */
function fail(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
}

const DEFAULT_SLOTS = ["10:00", "11:00", "12:00", "14:00", "15:00", "16:00", "17:00"];
const PUBLIC_STATUSES = new Set(["published", "active"]);
const ACTIVE_BOOKINGS = new Set(["pending", "confirmed"]);
const ACTIVE_RESERVATIONS = new Set(["pending", "confirmed", "paid", "payment_review", "completed"]);

function propertyFor(db, id) {
  if (typeof id !== "string" || !id.trim() || id.length > 200)
    fail("Select a property.");
  const property = db.properties?.find((item) => item.id === id);
  if (!property || (property.status && !PUBLIC_STATUSES.has(property.status)) ||
      property.published === false || property.active === false)
    fail("This property is not available.", 404);
  return property;
}

function cleanText(value, max, label, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) fail(`${label} is required.`);
    return "";
  }
  if (typeof value !== "string" || value.trim().length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(value))
    fail(`Enter a valid ${label.toLowerCase()}.`);
  const result = value.trim();
  if (required && !result) fail(`${label} is required.`);
  return result;
}

function contact(input) {
  const name = cleanText(input?.name, 100, "Name", true);
  if (name.length < 2) fail("Enter your full name.");
  const email = cleanText(input.email, 254, "Email", true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email))
    fail("Enter a valid email address.");
  const phone = cleanText(input.phone, 32, "Phone number");
  if (phone && (!/^\+?[\d\s().-]+$/.test(phone) || phone.replace(/\D/g, "").length < 7 || phone.replace(/\D/g, "").length > 20))
    fail("Enter a valid phone number.");
  return { name, email, phone };
}

function validDate(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) &&
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
}

// All listed properties are Dubai-based. Dubai stays on UTC+04:00 throughout the year.
function localTime(date, time = "00:00") {
  return Date.parse(`${date}T${time}:00+04:00`);
}

function clockValue(now) {
  const timestamp = new Date(now).getTime();
  if (!Number.isFinite(timestamp)) fail("Invalid date.");
  return timestamp;
}

function bookingSlots(db) {
  const configured = db.settings?.booking?.slots;
  if (!Array.isArray(configured)) return DEFAULT_SLOTS;
  const slots = [...new Set(configured.filter((value) =>
    typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)))].sort();
  return slots.length ? slots : DEFAULT_SLOTS;
}

function maximumBookingDays(db) {
  const days = Number(db.settings?.booking?.daysAhead);
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : 90;
}

/** Future, unoccupied viewing times (Asia/Dubai local time).
 * Past or out-of-range dates return an empty list.
 */
export function availableSlots(db, propertyId, date, now = new Date()) {
  propertyFor(db, propertyId);
  if (!validDate(date)) fail("Enter a valid viewing date.");
  const timestamp = clockValue(now);
  if (localTime(date) > timestamp + maximumBookingDays(db) * 86_400_000) return [];
  const occupied = new Set((db.bookings || [])
    .filter((booking) => booking.propertyId === propertyId && booking.date === date && ACTIVE_BOOKINGS.has(booking.status))
    .map((booking) => booking.time));
  return bookingSlots(db).filter((slot) => localTime(date, slot) > timestamp && !occupied.has(slot));
}

export function createBooking(db, input, now = new Date()) {
  const property = propertyFor(db, input?.propertyId);
  const details = contact(input);
  const message = cleanText(input.message, 1000, "Message");
  if (!availableSlots(db, property.id, input.date, now).includes(input.time))
    fail("This viewing time is unavailable. Choose another date or time.", 409);
  const timestamp = new Date(clockValue(now)).toISOString();
  const booking = {
    id: randomUUID(),
    propertyId: property.id,
    propertyName: property.name,
    ...details,
    date: input.date,
    time: input.time,
    timeZone: "Asia/Dubai",
    message,
    status: "pending",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  (db.bookings ||= []).push(booking);
  return booking;
}

const BOOKING_TRANSITIONS = {
  pending: new Set(["confirmed", "cancelled", "declined"]),
  confirmed: new Set(["completed", "cancelled"]),
  completed: new Set(),
  cancelled: new Set(),
  declined: new Set(),
};
export function updateBooking(db, id, status) {
  const booking = db.bookings?.find((item) => item.id === id);
  if (!booking) fail("Viewing request not found.", 404);
  if (booking.status === status) return booking;
  if (!BOOKING_TRANSITIONS[booking.status]?.has(status))
    fail("Invalid viewing status change.", 409);
  booking.status = status;
  booking.updatedAt = new Date().toISOString();
  return booking;
}

function aedMinor(value, label) {
  // Convert once to integer fils; never trust a client-supplied checkout total.
  const number = typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN;
  const minor = Math.round(number * 100);
  if (!Number.isFinite(number) || number < 0 || !Number.isSafeInteger(minor))
    fail(`Invalid ${label.toLowerCase()} configuration.`, 500);
  return minor;
}

export function quoteReservation(db, propertyId) {
  const property = propertyFor(db, propertyId);
  const priceMinor = aedMinor(property.price, "Property price");
  if (!priceMinor) fail("Reservation pricing is not configured for this property.", 409);

  const rawPercent = db.settings?.pricing?.depositPercent ?? 1;
  const percent = Number(rawPercent);
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100)
    fail("Invalid deposit percentage configuration.", 500);

  const depositMinor = property.deposit !== undefined && property.deposit !== null && property.deposit !== ""
    ? aedMinor(property.deposit, "Reservation deposit")
    : Math.round(priceMinor * percent / 100);
  const feeMinor = aedMinor(db.settings?.pricing?.serviceFee ?? 0, "Service fee");
  const totalMinor = depositMinor + feeMinor;
  if (depositMinor < 1 || depositMinor > priceMinor || !Number.isSafeInteger(totalMinor))
    fail("Invalid reservation amount configuration.", 500);

  return {
    propertyId: property.id,
    propertyName: property.name,
    purpose: property.purpose || "",
    price: priceMinor / 100,
    deposit: depositMinor / 100,
    serviceFee: feeMinor / 100,
    total: totalMinor / 100,
    balance: (priceMinor - depositMinor) / 100,
    currency: "AED",
    amountMinor: totalMinor,
  };
}

/** A reservation is a request, not a concluded property purchase or tenancy. */
export function createReservation(db, input, now = new Date()) {
  if (input?.consent !== true)
    fail("Please confirm the reservation terms.");
  const quote = quoteReservation(db, input.propertyId);
  const details = contact(input);
  if ((db.reservations || []).some((item) =>
    item.propertyId === quote.propertyId && ACTIVE_RESERVATIONS.has(item.status)))
    fail("A reservation request already exists for this property. Please contact the agent.", 409);
  const timestamp = new Date(clockValue(now)).toISOString();
  const reservation = {
    id: randomUUID(),
    propertyId: quote.propertyId,
    propertyName: quote.propertyName,
    ...details,
    quote,
    consent: true,
    status: "pending",
    paymentStatus: "unpaid",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  (db.reservations ||= []).push(reservation);
  return reservation;
}

const RESERVATION_TRANSITIONS = {
  pending: new Set(["confirmed", "cancelled", "expired"]),
  confirmed: new Set(["completed", "cancelled", "expired"]),
  paid: new Set(["confirmed", "completed"]),
  payment_review: new Set(["confirmed", "completed"]),
  completed: new Set(),
  cancelled: new Set(),
  expired: new Set(),
};
export function updateReservation(db, id, status) {
  const reservation = db.reservations?.find((item) => item.id === id);
  if (!reservation) fail("Reservation not found.", 404);
  if (reservation.status === status) return reservation;
  if (!RESERVATION_TRANSITIONS[reservation.status]?.has(status))
    fail("Invalid reservation status change.", 409);
  // A paid reservation must not be marked cancelled or expired as a substitute for a refund.
  if (reservation.paymentStatus === "paid" && ["cancelled", "expired"].includes(status))
    fail("Process a verified refund before cancelling a paid reservation.", 409);
  reservation.status = status;
  reservation.updatedAt = new Date().toISOString();
  return reservation;
}

/** Create an actual hosted Stripe Checkout Session. No card information touches this app.
 * Configure STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and APP_BASE_URL on the server.
 * Live mode additionally requires PAYMENTS_LIVE=true and HTTPS.
 * Reference: https://docs.stripe.com/api/checkout/sessions/create
 */
export async function createStripeCheckout(reservation, settings = {}, env = process.env, fetchImpl = fetch) {
  if (settings.payments?.enabled === false || env.PAYMENTS_ENABLED === "false")
    return null;
  const key = env.STRIPE_SECRET_KEY || "";
  if (!key || !env.APP_BASE_URL || !env.STRIPE_WEBHOOK_SECRET) return null;
  const liveMode = key.startsWith("sk_live_");
  if (!liveMode && !key.startsWith("sk_test_"))
    fail("Stripe secret key configuration is invalid.", 503);
  if (liveMode && env.PAYMENTS_LIVE !== "true")
    fail("Live payments are not enabled.", 503);

  let origin;
  try {
    const parsed = new URL(env.APP_BASE_URL);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    if (parsed.username || parsed.password || parsed.search || parsed.hash ||
        (parsed.protocol !== "https:" && !(local && !liveMode && parsed.protocol === "http:")))
      throw new Error();
    origin = parsed.origin;
  } catch {
    fail("Checkout return URL is not configured safely.", 503);
  }

  if (!reservation?.id || !["pending", "confirmed"].includes(reservation.status) ||
      reservation.paymentStatus !== "unpaid")
    fail("This reservation cannot be paid.", 409);
  const amount = aedMinor(reservation.quote?.total, "Reservation payment");
  if (!amount || amount !== reservation.quote.amountMinor || reservation.quote.currency !== "AED")
    fail("The reservation amount is invalid.", 409);
  if (amount > 99_999_999)
    fail("The reservation amount exceeds the supported online Checkout limit.", 409);

  const form = new URLSearchParams({
    mode: "payment",
    "payment_method_types[0]": "card",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "aed",
    "line_items[0][price_data][unit_amount]": String(amount),
    "line_items[0][price_data][product_data][name]": `Reservation deposit: ${reservation.propertyName}`,
    "line_items[0][price_data][product_data][description]": "Reservation deposit and configured service fee, not payment of the full property price.",
    customer_email: reservation.email,
    client_reference_id: reservation.id,
    "metadata[reservationId]": reservation.id,
    "metadata[propertyId]": reservation.propertyId,
    success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/?checkout=cancelled`,
  });
  let response;
  try {
    response = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": `arqvella-reservation-${reservation.id}`,
      },
      body: form.toString(),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    fail("The payment provider could not be reached. Please try again.", 502);
  }
  let data;
  try { data = await response.json(); } catch { fail("Invalid payment provider response.", 502); }
  if (!response.ok || typeof data.id !== "string" || !data.id.startsWith("cs_") || typeof data.url !== "string")
    fail("The payment provider could not create the checkout session.", 502);
  try {
    const url = new URL(data.url);
    if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com" || url.username || url.password)
      throw new Error();
  } catch { fail("The payment provider returned an invalid checkout URL.", 502); }
  if (typeof data.livemode === "boolean" && data.livemode !== liveMode)
    fail("The payment provider returned a mismatched payment mode.", 502);
  return { id: data.id, url: data.url, liveMode };
}

/** Verify the signature against the exact, unmodified raw HTTP request bytes.
 * Reference: https://docs.stripe.com/webhooks/signature
 */
export function verifyStripeWebhook(rawBody, signature, secret, now = Date.now()) {
  if (!secret || typeof signature !== "string" || !signature || (!Buffer.isBuffer(rawBody) && typeof rawBody !== "string"))
    fail("Webhook signature is missing.", 400);
  const parts = signature.split(",").map((part) => part.trim().split("=", 2));
  const timestamps = parts.filter(([name]) => name === "t").map(([, value]) => value);
  const candidates = parts.filter(([name]) => name === "v1").map(([, value]) => value);
  if (timestamps.length !== 1 || !/^\d{1,12}$/.test(timestamps[0]) || !candidates.length)
    fail("Invalid webhook signature.", 400);
  const timestamp = Number(timestamps[0]);
  const instant = clockValue(now);
  if (Math.abs(Math.floor(instant / 1000) - timestamp) > 300)
    fail("Expired webhook signature.", 400);

  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, "utf8");
  const expected = createHmac("sha256", secret)
    .update(`${timestamps[0]}.`, "utf8").update(body).digest();
  const verified = candidates.some((candidate) => {
    if (typeof candidate !== "string" || !/^[a-f0-9]{64}$/i.test(candidate)) return false;
    return timingSafeEqual(expected, Buffer.from(candidate, "hex"));
  });
  if (!verified) fail("Invalid webhook signature.", 400);
  let event;
  try { event = JSON.parse(body.toString("utf8")); } catch { fail("Invalid webhook body.", 400); }
  if (!event || typeof event.id !== "string" || typeof event.type !== "string")
    fail("Invalid webhook event.", 400);
  return event;
}

/** Call ONLY after verifyStripeWebhook succeeds, while committing the database update atomically. */
export function applyStripeEvent(db, event) {
  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event?.type))
    return { applied: false, reason: "unhandled-event" };
  const session = event.data?.object;
  if (!session || session.payment_status !== "paid")
    return { applied: false, reason: "payment-not-complete" };
  const reservation = db.reservations?.find((item) => item.id === session.metadata?.reservationId);
  if (!reservation) return { applied: false, reason: "unknown-reservation" };
  if (!reservation.stripeSessionId || reservation.stripeSessionId !== session.id ||
      session.metadata?.propertyId !== reservation.propertyId ||
      session.currency !== reservation.quote.currency.toLowerCase() ||
      session.amount_total !== reservation.quote.amountMinor ||
      (session.client_reference_id && session.client_reference_id !== reservation.id) ||
      (typeof reservation.stripeLiveMode === "boolean" && reservation.stripeLiveMode !== session.livemode))
    fail("Payment event does not match the reservation.", 409);

  if (reservation.paymentStatus === "paid")
    return { applied: false, reason: "already-paid", reservation };
  const timestamp = new Date().toISOString();
  reservation.paymentStatus = "paid";
  reservation.status = ["pending", "confirmed"].includes(reservation.status) ? "paid" : "payment_review";
  reservation.stripeEventId = event.id;
  reservation.paidAt = timestamp;
  reservation.updatedAt = timestamp;
  return { applied: true, reason: "payment-recorded", reservation };
}
