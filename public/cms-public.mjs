const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (n) =>
  "AED " + Number(n || 0).toLocaleString("en-AE", { maximumFractionDigits: 2 });
const defaults = {
  backend: false,
  demoMode: true,
  booking: {
    slots: ["10:00", "11:00", "12:00", "14:00", "15:00", "16:00", "17:00"],
    daysAhead: 90,
  },
  pricing: { depositPercent: 1, serviceFee: 0 },
  analytics: { enabled: false, gaId: "", pixelId: "" },
  paymentEnabled: false,
};
window.arqConfig = defaults;
try {
  const r = await fetch("/api/public/config", {
    headers: { Accept: "application/json" },
  });
  if (r.ok && r.headers.get("content-type")?.includes("application/json"))
    window.arqConfig = { ...defaults, ...(await r.json()) };
} catch {}
const config = window.arqConfig;
let properties = [];
try {
  const r = await fetch("/data/properties.json");
  properties = await r.json();
} catch {}
const api = async (path, method = "GET", input) => {
  const r = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: input === undefined ? undefined : JSON.stringify(input),
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.error || "Request failed.");
  return d;
};
if (config.backend && !config.demoMode) {
  const label = $("#enquiry-form label.checkbox");
  if (label)
    label.lastChild.textContent =
      " I consent to my contact information being used to respond to this request.";
}
const dlg = document.createElement("dialog");
dlg.id = "customer-dialog";
dlg.className = "customer-dialog";
dlg.setAttribute("aria-labelledby", "customer-title");
document.body.append(dlg);
const state = { kind: "", id: "" };
function dateValue(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return m.year + "-" + m.month + "-" + m.day;
}
function closeOthers() {
  for (const other of document.querySelectorAll("dialog[open]"))
    if (other !== dlg) other.close();
}
function contactFields() {
  return `<div class="customer-fields"><label>Full name<input name="name" autocomplete="name" required minlength="2" maxlength="100" placeholder="Your name"></label><label>Email<input type="email" name="email" autocomplete="email" required maxlength="254" placeholder="Email address"></label><label class="full">Phone (optional)<input type="tel" name="phone" autocomplete="tel" placeholder="+971"></label></div>`;
}
function status(text) {
  const p = $("#customer-status");
  if (p) p.textContent = text;
}
function demoNote() {
  return config.backend
    ? config.demoMode
      ? "Portfolio mode. Requests are retained in the admin dashboard for testing; no payment or live booking."
      : "A viewing or reservation request is subject to confirmation."
    : "Interactive portfolio preview. No personal information is submitted or payment taken.";
}
function shell(title, subtitle, html) {
  closeOthers();
  dlg.innerHTML =
    `<button class="dialog-close" type="button" data-customer-close aria-label="Close">×</button><div class="customer-inner"><p class="eyebrow">ARQVELLA ESTATES</p><h2 id="customer-title">${e(title)}</h2><p class="customer-sub">${e(subtitle)}</p>${html}</div>`.replace(
      /\bundefined\b/g,
      "",
    );
  if (!dlg.open) dlg.showModal();
}
function e(s) {
  return esc(s);
}
async function openBooking(id) {
  const property = properties.find((p) => p.id === id);
  if (!property) return;
  state.kind = "booking";
  state.id = id;
  const tomorrow = dateValue(new Date(Date.now() + 86400000)),
    today = dateValue(new Date());
  shell(
    "Schedule a viewing",
    property.name + ` · ${property.area}`,
    `<form id="customer-form">${contactFields()}<div class="customer-fields"><label>Viewing date<input name="date" id="viewing-date" type="date" required min="${today}" value="${tomorrow}"></label><label>Available times (Dubai)<select name="time" id="viewing-time" required><option value="">Choose a date</option></select></label><label class="full">Message<textarea name="message" rows="3" maxlength="1000" placeholder="Any viewing preferences?"></textarea></label></div><label class="customer-consent"><input type="checkbox" name="consent" required> I understand this is a viewing request, not a confirmed appointment.</label><button type="submit" class="btn btn-dark">Submit viewing request</button><p class="customer-note">${e(demoNote())}</p><p id="customer-status" role="status" aria-live="polite"></p></form>`,
  );
  $("#viewing-date").addEventListener("change", loadSlots);
  await loadSlots();
}
async function loadSlots() {
  const date = $("#viewing-date").value,
    select = $("#viewing-time");
  if (!date) return;
  select.disabled = true;
  try {
    const slots = config.backend
      ? (
          await api(
            "/api/availability?propertyId=" +
              encodeURIComponent(state.id) +
              "&date=" +
              encodeURIComponent(date),
          )
        ).slots
      : config.booking.slots;
    select.replaceChildren();
    const prompt = document.createElement("option");
    prompt.value = "";
    prompt.textContent = slots.length ? "Choose a time" : "No times available";
    select.append(prompt);
    for (const slot of slots) {
      const o = document.createElement("option");
      o.value = slot;
      o.textContent = slot;
      select.append(o);
    }
  } catch (err) {
    status(err.message);
  } finally {
    select.disabled = false;
  }
}
async function openReservation(id) {
  const property = properties.find((p) => p.id === id);
  if (!property) return;
  state.kind = "reserve";
  state.id = id;
  let quote;
  try {
    quote = config.backend
      ? (await api("/api/quote?propertyId=" + encodeURIComponent(id))).quote
      : {
          price: property.price,
          deposit:
            property.deposit ||
            (property.price * config.pricing.depositPercent) / 100,
          serviceFee: config.pricing.serviceFee || 0,
          purpose: property.purpose,
        };
    if (!config.backend) {
      quote.total = quote.deposit + quote.serviceFee;
      quote.balance = quote.price - quote.deposit;
    }
  } catch (err) {
    shell(
      "Reservation checkout",
      property.name,
      `<p class="customer-note">${e(err.message)}</p>`,
    );
    return;
  }
  shell(
    "Reservation checkout",
    property.name + ` · ${property.area}`,
    `<div class="quote-box"><div><span>${property.purpose === "Rent" ? "Annual rent" : "Property price"}</span><strong>${money(quote.price)}</strong></div><div><span>Reservation deposit</span><strong>${money(quote.deposit)}</strong></div><div><span>Service fee</span><strong>${money(quote.serviceFee)}</strong></div><div class="quote-total"><span>Due for reservation</span><strong>${money(quote.total)}</strong></div><div><span>Remaining property balance</span><strong>${money(quote.balance)}</strong></div></div><form id="customer-form">${contactFields()}<label class="customer-consent"><input type="checkbox" name="consent" required> I acknowledge the reservation quote and understand that it is subject to confirmation.</label><button class="btn btn-dark" type="submit">${config.paymentEnabled ? "Continue to secure checkout" : "Submit reservation request"}</button><p class="customer-note">${e(demoNote())} ${config.paymentEnabled ? "Payment is handled by the configured provider." : "No card payment is collected in this mode."}</p><p id="customer-status" role="status" aria-live="polite"></p></form>`,
  );
  window.arqTrack?.("InitiateCheckout", {
    content_ids: [id],
    currency: "AED",
    value: quote.total,
  });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.bookView) openBooking(b.dataset.bookView);
  if (b.dataset.reserve) openReservation(b.dataset.reserve);
  if (b.hasAttribute("data-customer-close")) dlg.close();
});
dlg.addEventListener("click", (e) => {
  if (e.target === dlg) dlg.close();
});
dlg.addEventListener("submit", async (ev) => {
  if (ev.target.id !== "customer-form") return;
  ev.preventDefault();
  const form = ev.target;
  if (!form.reportValidity()) return;
  const btn = form.querySelector("button[type=submit]");
  btn.disabled = true;
  const input = Object.fromEntries(new FormData(form));
  input.propertyId = state.id;
  input.consent = input.consent === "on";
  try {
    if (!config.backend) {
      status(
        "Your showcase form is valid. No information was transmitted and no appointment or reservation was made.",
      );
      form.reset();
      return;
    }
    const data = await api(
      state.kind === "booking" ? "/api/bookings" : "/api/reservations",
      "POST",
      input,
    );
    const result = data.booking || data.reservation;
    status(
      `Request received. Reference: ${result.reference}. ${data.demo ? "Portfolio request stored in the admin dashboard; no live booking or payment." : "Await confirmation from the property team."}` +
        (data.paymentError
          ? " Payment could not be initiated: " + data.paymentError
          : ""),
    );
    form.reset();
    window.arqTrack?.("Lead", { content_ids: [state.id] });
    if (data.checkoutUrl) {
      const a = document.createElement("a");
      a.href = data.checkoutUrl;
      a.className = "btn btn-gold";
      a.textContent = "Open secure payment page";
      $("#customer-status").after(a);
    }
  } catch (e) {
    status(e.message || "Unable to submit request.");
  } finally {
    btn.disabled = false;
  }
});
const params = new URLSearchParams(location.search);
if (params.has("checkout")) {
  const box = document.createElement("div");
  box.className = "checkout-return";
  box.setAttribute("role", "status");
  box.textContent =
    params.get("checkout") === "success"
      ? "Checkout returned successfully. Payment status is verified separately by the payment provider; this page does not confirm a property purchase."
      : "Checkout was cancelled. No new payment is confirmed.";
  document.body.prepend(box);
}
// Optional, consent-based analytics. Never place names, emails or telephone numbers in analytics events.
const analytics = config.analytics;
let consent = "";
try {
  consent = localStorage.getItem("arqvella.analyticsConsent") || "";
} catch {}
let initialized = false;
function initTracking() {
  if (
    initialized ||
    !analytics.enabled ||
    (!analytics.gaId && !analytics.pixelId)
  )
    return;
  initialized = true;
  if (analytics.gaId) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () {
      window.dataLayer.push(arguments);
    };
    const script = document.createElement("script");
    script.async = true;
    script.src =
      "https://www.googletagmanager.com/gtag/js?id=" +
      encodeURIComponent(analytics.gaId);
    document.head.append(script);
    window.gtag("js", new Date());
    window.gtag("config", analytics.gaId, { anonymize_ip: true });
  }
  if (analytics.pixelId) {
    const fbq = function () {
      fbq.callMethod
        ? fbq.callMethod.apply(fbq, arguments)
        : fbq.queue.push(arguments);
    };
    fbq.queue = [];
    fbq.loaded = true;
    fbq.version = "2.0";
    window.fbq = fbq;
    window._fbq = fbq;
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.append(script);
    fbq("init", analytics.pixelId);
    fbq("track", "PageView");
  }
  window.arqTrack = (name, details = {}) => {
    if (consent !== "yes") return;
    if (analytics.gaId && window.gtag)
      window.gtag(
        "event",
        name === "Lead"
          ? "generate_lead"
          : name === "InitiateCheckout"
            ? "begin_checkout"
            : "view_item",
        details,
      );
    if (analytics.pixelId && window.fbq) window.fbq("track", name, details);
  };
}
if (analytics.enabled && (analytics.gaId || analytics.pixelId)) {
  const banner = document.createElement("aside");
  banner.className = "consent-banner";
  banner.innerHTML =
    '<div><strong>Analytics preferences</strong><p>Optional analytics help improve the property experience. Allow or decline tracking.</p></div><button class="btn btn-dark" data-consent="yes">Allow</button><button class="btn" data-consent="no">Decline</button>';
  banner.hidden = !!consent;
  document.body.append(banner);
  const privacy = document.createElement("button");
  privacy.className = "privacy-settings link-btn";
  privacy.textContent = "Analytics preferences";
  document.querySelector(".footer-bottom")?.append(privacy);
  privacy.addEventListener("click", () => (banner.hidden = false));
  banner.addEventListener("click", (ev) => {
    const v = ev.target.closest("[data-consent]")?.dataset.consent;
    if (!v) return;
    consent = v;
    try {
      localStorage.setItem("arqvella.analyticsConsent", v);
    } catch {}
    banner.hidden = true;
    if (v === "yes") initTracking();
    else if (initialized) {
      if (window.fbq) window.fbq("consent", "revoke");
      if (window.gtag)
        window.gtag("consent", "update", {
          analytics_storage: "denied",
          ad_storage: "denied",
        });
    }
  });
  if (consent === "yes") initTracking();
}
