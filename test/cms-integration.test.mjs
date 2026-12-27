import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "../server.mjs";
const adminPassword = "Test-only-strong-password-2026";
test("CMS end-to-end: permission, property CRUD, content, SEO, media, bookings, pricing and SMTP", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "arqvella-test-"));
  const sent = [];
  const env = {
    ADMIN_EMAIL: "admin@example.test",
    ADMIN_PASSWORD: adminPassword,
    CMS_SECRET: "test-only-cms-secret-not-for-production-123456",
  };
  const smtpFactory = (options) => ({
    verify: async () => true,
    sendMail: async (mail) => {
      sent.push({ options, mail });
      return { accepted: [mail.to] };
    },
    close() {},
  });
  const server = await createServer({ dataDir, env, smtpFactory });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await rm(dataDir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  let cookie = "",
    csrf = "";
  async function req(path, method = "GET", input, auth = true) {
    const r = await fetch(base + path, {
      method,
      headers: {
        ...(input !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(auth && cookie ? { Cookie: cookie, "X-CSRF-Token": csrf } : {}),
      },
      body: input === undefined ? undefined : JSON.stringify(input),
    });
    let value;
    const type = r.headers.get("content-type") || "";
    if (type.includes("application/json")) value = await r.json();
    else value = await r.text();
    return { status: r.status, value, headers: r.headers };
  }
  assert.equal(
    (await req("/api/admin/state", "GET", undefined, false)).status,
    401,
  );
  assert.match(
    (await req("/admin", "GET", undefined, false)).value,
    /Site administration/,
  );
  const landing = (await req("/", "GET", undefined, false)).value;
  assert.ok(!landing.includes("Site management"));
  assert.equal(
    (
      await req(
        "/api/admin/login",
        "POST",
        { email: env.ADMIN_EMAIL, password: "wrong" },
        false,
      )
    ).status,
    401,
  );
  const login = await req(
    "/api/admin/login",
    "POST",
    { email: env.ADMIN_EMAIL, password: adminPassword },
    false,
  );
  assert.equal(login.status, 200);
  cookie = login.headers.get("set-cookie").split(";")[0];
  csrf = login.value.csrf;
  assert.match((await req("/admin")).value, /Site management/);
  const bad = await fetch(base + "/api/admin/settings", {
    method: "PUT",
    headers: { cookie, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(bad.status, 403);
  let state = (await req("/api/admin/state")).value;
  assert.equal(state.properties.length, 8);
  assert.equal(state.schema.length, 13);
  const draft = {
    name: "Test Residence",
    slug: "test-residence",
    type: "Villa",
    area: "Dubai Hills",
    purpose: "Buy",
    price: "1000000",
    deposit: "10000",
    beds: "4",
    baths: "3",
    size: "2000",
    image: "/assets/photos/hero.jpg",
    alt: "Property",
    tag: "Test",
    description: "Test property description",
    features: "Pool\nGarden",
    status: "published",
    seoTitle: "SEO Residence",
    seoDescription: "SEO sample",
  };
  const newP = await req("/api/admin/properties", "POST", draft);
  assert.equal(newP.status, 201);
  const id = newP.value.id;
  assert.equal(
    (await req("/api/properties?area=Dubai%20Hills", "GET", undefined, false))
      .value.properties.length,
    3,
  );
  assert.match(
    (await req("/properties/test-residence/", "GET", undefined, false)).value,
    /SEO Residence/,
  );
  assert.equal(
    (
      await req("/api/admin/properties/" + id, "PUT", {
        ...draft,
        status: "draft",
      })
    ).status,
    200,
  );
  assert.equal(
    (await req("/properties/test-residence/", "GET", undefined, false)).status,
    404,
  );
  assert.equal(
    (await req("/api/admin/properties/" + id, "DELETE")).status,
    200,
  );
  const field = state.schema
    .find((s) => s.key === "home")
    .fields.find((f) => f.kind === "text" && f.label.startsWith("H1"));
  assert.equal(
    (
      await req("/api/admin/content", "PUT", {
        values: { [field.id]: "Updated homepage heading" },
        sections: state.sections,
      })
    ).status,
    200,
  );
  assert.match(
    (await req("/", "GET", undefined, false)).value,
    /Updated homepage heading/,
  );
  const page = await req("/api/admin/pages", "POST", {
    title: "Investment guide",
    slug: "investment-guide",
    seoTitle: "Guide SEO",
    seoDescription: "A test description",
    keywords: "property",
    ogImage: "/assets/photos/hero.jpg",
    status: "published",
    indexable: false,
    showInNav: true,
    body: "First paragraph.\n<script>not executable</script>",
  });
  assert.equal(page.status, 201);
  const pageHtml = (
    await req("/page/investment-guide/", "GET", undefined, false)
  ).value;
  assert.match(pageHtml, /Guide SEO/);
  assert.match(pageHtml, /&lt;script&gt;/);
  assert.equal(
    (
      await req("/api/admin/settings", "PUT", {
        brandName: "ARQVELLA TEST",
        colors: { accent: "#abcdef" },
        analytics: {
          enabled: true,
          gaId: "G-TEST1234",
          pixelId: "123456789012345",
        },
        pricing: { depositPercent: 2, serviceFee: 100 },
        booking: { slots: ["10:00", "11:00"], daysAhead: 90 },
        smtp: {
          enabled: true,
          host: "smtp.example.test",
          port: 587,
          secure: false,
          user: "user",
          password: "test-smtp-secret",
          from: "from@example.test",
          notify: "notify@example.test",
        },
      })
    ).status,
    200,
  );
  state = (await req("/api/admin/state")).value;
  assert.ok(state.settings.smtp.passwordSet);
  assert.ok(!JSON.stringify(state).includes("test-smtp-secret"));
  assert.ok(!JSON.stringify(state.settings).includes("passwordCipher"));
  const stored = await readFile(join(dataDir, "cms.json"), "utf8");
  assert.ok(!stored.includes("test-smtp-secret"));
  assert.match(stored, /passwordCipher/);
  assert.equal((await req("/api/admin/smtp/test", "POST", {})).status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].mail.to, "notify@example.test");
  assert.match(
    (await req("/", "GET", undefined, false)).value,
    /ARQVELLA TEST/,
  );
  const cfg = (await req("/api/public/config", "GET", undefined, false)).value;
  assert.equal(cfg.analytics.gaId, "G-TEST1234");
  assert.ok(!cfg.smtp);
  const encoded = Buffer.from(
    await readFile(
      new URL("../public/assets/photos/hero.jpg", import.meta.url),
    ),
  ).toString("base64");
  const media = await req("/api/admin/media", "POST", {
    name: "test.jpg",
    data: encoded,
  });
  assert.equal(media.status, 201);
  assert.equal(
    (await req(media.value.url, "GET", undefined, false)).status,
    200,
  );
  assert.equal(
    (await req("/api/admin/settings", "PUT", { logo: media.value.url })).status,
    200,
  );
  assert.equal(
    (await req("/api/admin/media/" + media.value.id, "DELETE")).status,
    409,
  );
  assert.equal(
    (await req("/api/admin/settings", "PUT", { logo: "/assets/logo.svg" }))
      .status,
    200,
  );
  assert.equal(
    (await req("/api/admin/media/" + media.value.id, "DELETE")).status,
    200,
  );
  const d = new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10);
  assert.equal(
    (
      await req(
        "/api/availability?propertyId=serene-court&date=" + d,
        "GET",
        undefined,
        false,
      )
    ).value.slots.length,
    2,
  );
  const viewing = {
    propertyId: "serene-court",
    name: "Demo User",
    email: "visitor@example.test",
    phone: "",
    date: d,
    time: "10:00",
    message: "Testing",
    consent: true,
  };
  const booked = await req("/api/bookings", "POST", viewing, false);
  assert.equal(booked.status, 201);
  assert.ok(booked.value.demo);
  assert.equal(
    (await req("/api/bookings", "POST", viewing, false)).status,
    409,
  );
  assert.equal(
    (
      await req("/api/admin/bookings/" + booked.value.booking.id, "PUT", {
        status: "confirmed",
      })
    ).status,
    200,
  );
  const quote = (
    await req("/api/quote?propertyId=horizon-loft", "GET", undefined, false)
  ).value.quote;
  assert.equal(quote.deposit, 99000);
  assert.equal(quote.total, 99100);
  const reservation = await req(
    "/api/reservations",
    "POST",
    {
      propertyId: "horizon-loft",
      name: "Demo User",
      email: "visitor@example.test",
      phone: "",
      consent: true,
    },
    false,
  );
  assert.equal(reservation.status, 201);
  assert.equal(reservation.value.checkoutUrl, null);
  assert.equal(reservation.value.reservation.paymentStatus, "unpaid");
  const enquiry = await req(
    "/api/enquiry",
    "POST",
    {
      name: "Demo User",
      email: "visitor@example.test",
      property: "",
      message: "Test",
      consent: true,
    },
    false,
  );
  assert.equal(enquiry.status, 200);
  const snapshot = (await req("/api/admin/state")).value;
  assert.equal(snapshot.bookings.length, 1);
  assert.equal(snapshot.reservations.length, 1);
  assert.equal(snapshot.enquiries.length, 1);
  assert.equal(
    sent.length,
    1,
    "demo customer requests must not send external email",
  );
  assert.equal((await req("/api/admin/backup")).status, 200);
  assert.equal(
    (await req("/data/cms.json", "GET", undefined, false)).status,
    404,
  );
  assert.equal((await req("/api/admin/logout", "POST", {})).status, 200);
  assert.equal((await req("/api/admin/state")).status, 401);
});
