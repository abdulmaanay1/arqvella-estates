import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  availableSlots, createBooking, updateBooking, quoteReservation,
  createReservation, updateReservation, createStripeCheckout,
  verifyStripeWebhook, applyStripeEvent,
} from "../lib/booking.mjs";

const now = new Date("2026-12-27T07:15:00Z"); // 11:15 in Dubai.
const date = "2026-12-27";
function database() {
  return {
    properties: [
      { id: "home", name: "Example Villa", price: 1_000_000, purpose: "Buy", status: "published" },
      { id: "rent", name: "Example Rental", price: 120_000, deposit: 6_000, purpose: "Rent" },
      { id: "hidden", name: "Draft", price: 200_000, status: "draft" },
    ],
    bookings: [],
    reservations: [],
    settings: { pricing: { depositPercent: 1, serviceFee: 125.25 } },
  };
}
const person = { name: "Portfolio Visitor", email: "DEMO@example.com", phone: "+971 50 123 4567" };
const bookingInput = { propertyId: "home", ...person, date, time: "12:00", message: "A demo viewing." };
const reservationInput = { propertyId: "home", ...person, consent: true };

test("Dubai viewing time, date horizon, availability, lifecycle and duplicate prevention", () => {
  const db = database();
  assert.deepEqual(availableSlots(db, "home", date, now), ["12:00", "14:00", "15:00", "16:00", "17:00"]);
  assert.deepEqual(availableSlots(db, "home", "2026-12-26", now), []);
  assert.deepEqual(availableSlots(db, "home", "2027-09-01", now), []);
  assert.throws(() => availableSlots(db, "hidden", date, now), { statusCode: 404 });
  assert.throws(() => availableSlots(db, "home", "2026-02-29", now), { statusCode: 400 });
  assert.throws(() => createBooking(db, { ...bookingInput, time: "10:00" }, now), { statusCode: 409 });
  assert.throws(() => createBooking(db, { ...bookingInput, email: "invalid" }, now), { statusCode: 400 });
  const booking = createBooking(db, bookingInput, now);
  assert.equal(booking.email, "demo@example.com");
  assert.equal(booking.status, "pending");
  assert.equal(booking.timeZone, "Asia/Dubai");
  assert.equal(db.bookings.length, 1);
  assert.ok(!availableSlots(db, "home", date, now).includes("12:00"));
  assert.throws(() => createBooking(db, { ...bookingInput, email: "other@example.com" }, now), { statusCode: 409 });
  assert.equal(updateBooking(db, booking.id, "confirmed").status, "confirmed");
  assert.throws(() => updateBooking(db, booking.id, "pending"), { statusCode: 409 });
  assert.equal(updateBooking(db, booking.id, "cancelled").status, "cancelled");
  assert.ok(availableSlots(db, "home", date, now).includes("12:00"));
  assert.equal(createBooking(db, bookingInput, now).status, "pending");
});

test("reservation quotes use server property pricing and exact minor currency amounts", () => {
  const db = database();
  assert.deepEqual(quoteReservation(db, "home"), {
    propertyId: "home", propertyName: "Example Villa", purpose: "Buy",
    price: 1_000_000, deposit: 10_000, serviceFee: 125.25, total: 10_125.25,
    balance: 990_000, currency: "AED", amountMinor: 1_012_525,
  });
  const rental = quoteReservation(db, "rent");
  assert.equal(rental.deposit, 6000);
  assert.equal(rental.amountMinor, 612525);
  assert.throws(() => quoteReservation(db, "hidden"), { statusCode: 404 });
  db.settings.pricing.depositPercent = -1;
  assert.throws(() => quoteReservation(db, "home"), { statusCode: 500 });
});

test("reservation validates consent, stores quote snapshot and enforces state transitions", () => {
  const db = database();
  assert.throws(() => createReservation(db, { ...reservationInput, consent: false }, now), { statusCode: 400 });
  const reservation = createReservation(db, { ...reservationInput, total: 1 }, now);
  assert.equal(reservation.quote.total, 10125.25);
  assert.equal(reservation.status, "pending");
  assert.equal(reservation.paymentStatus, "unpaid");
  db.properties[0].price = 2_000_000;
  assert.equal(reservation.quote.price, 1_000_000);
  assert.throws(() => createReservation(db, reservationInput, now), { statusCode: 409 });
  assert.throws(() => updateReservation(db, reservation.id, "paid"), { statusCode: 409 });
  assert.equal(updateReservation(db, reservation.id, "confirmed").status, "confirmed");
  assert.equal(updateReservation(db, reservation.id, "cancelled").status, "cancelled");
  assert.equal(createReservation(db, reservationInput, now).quote.price, 2_000_000);
});

test("checkout is disabled without credentials, live guarded, and submits server amount to a mocked Stripe API", async () => {
  const db = database();
  const reservation = createReservation(db, reservationInput, now);
  let calls = 0;
  const provider = async (url, options) => {
    calls++;
    assert.equal(url, "https://api.stripe.com/v1/checkout/sessions");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.Authorization, "Bearer sk_test_example");
    assert.equal(options.headers["Idempotency-Key"], `arqvella-reservation-${reservation.id}`);
    const form = new URLSearchParams(options.body);
    assert.equal(form.get("line_items[0][price_data][unit_amount]"), "1012525");
    assert.equal(form.get("line_items[0][price_data][currency]"), "aed");
    assert.equal(form.get("metadata[reservationId]"), reservation.id);
    assert.equal(form.get("client_reference_id"), reservation.id);
    assert.equal(form.get("success_url"), "https://example.com/?checkout=success&session_id={CHECKOUT_SESSION_ID}");
    return { ok: true, json: async () => ({ id: "cs_test_example", url: "https://checkout.stripe.com/c/pay/example", livemode: false }) };
  };
  assert.equal(await createStripeCheckout(reservation, db.settings, {}, provider), null);
  const env = { STRIPE_SECRET_KEY: "sk_test_example", STRIPE_WEBHOOK_SECRET: "whsec_example", APP_BASE_URL: "https://example.com" };
  await assert.rejects(createStripeCheckout(reservation, db.settings, { ...env, STRIPE_SECRET_KEY: "sk_live_example" }, provider), { statusCode: 503 });
  assert.equal(calls, 0);
  assert.equal(await createStripeCheckout(reservation, { payments: { enabled: false } }, env, provider), null);
  const checkout = await createStripeCheckout(reservation, db.settings, env, provider);
  assert.deepEqual(checkout, { id: "cs_test_example", url: "https://checkout.stripe.com/c/pay/example", liveMode: false });
  assert.equal(reservation.paymentStatus, "unpaid");
  const badProvider = async () => ({ ok: true, json: async () => ({ id: "cs_test_bad", url: "https://evil.example.com/" }) });
  await assert.rejects(createStripeCheckout(reservation, db.settings, env, badProvider), { statusCode: 502 });
});

test("raw signed Stripe webhook is time-bound and only matched fully paid events mark a reservation paid", () => {
  const db = database();
  const reservation = createReservation(db, reservationInput, now);
  reservation.stripeSessionId = "cs_test_example";
  reservation.stripeLiveMode = false;
  const event = {
    id: "evt_test", type: "checkout.session.completed",
    data: { object: {
      id: "cs_test_example", metadata: { reservationId: reservation.id, propertyId: reservation.propertyId },
      client_reference_id: reservation.id, payment_status: "paid", amount_total: reservation.quote.amountMinor,
      currency: "aed", livemode: false,
    }},
  };
  const body = Buffer.from(JSON.stringify(event));
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const secret = "whsec_example";
  const signed = createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest("hex");
  const signature = `t=${timestamp},v1=${signed}`;
  assert.throws(() => verifyStripeWebhook(body, signature, "wrong", now), { statusCode: 400 });
  assert.throws(() => verifyStripeWebhook(body, signature, secret, now.getTime() + 301_000), { statusCode: 400 });
  assert.throws(() => verifyStripeWebhook(Buffer.concat([body, Buffer.from(" ")]), signature, secret, now), { statusCode: 400 });
  const verified = verifyStripeWebhook(body, signature, secret, now);
  assert.equal(verified.id, event.id);
  const mismatched = structuredClone(verified);
  mismatched.data.object.amount_total++;
  assert.throws(() => applyStripeEvent(db, mismatched), { statusCode: 409 });
  const unpaid = structuredClone(verified);
  unpaid.data.object.payment_status = "unpaid";
  assert.equal(applyStripeEvent(db, unpaid).reason, "payment-not-complete");
  assert.equal(reservation.paymentStatus, "unpaid");
  assert.equal(applyStripeEvent(db, verified).applied, true);
  assert.equal(reservation.status, "paid");
  assert.equal(reservation.paymentStatus, "paid");
  assert.equal(applyStripeEvent(db, verified).reason, "already-paid");
  assert.equal(updateReservation(db, reservation.id, "confirmed").status, "confirmed");
  assert.throws(() => updateReservation(db, reservation.id, "cancelled"), { statusCode: 409 });
});
