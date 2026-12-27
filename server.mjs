import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname, dirname, sep, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  randomUUID,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import nodemailer from "nodemailer";
import { filterProperties, validEnquiry } from "./public/catalog.mjs";
import {
  Store,
  createInitial,
  contentSchema,
  publicProperties,
  publicSettings,
  adminSettings,
  verifyProperty,
  verifyPage,
  saveContent,
  updateSettings,
  uploadMedia,
  removeMedia,
  listStock,
  renderPublic,
  unseal,
  err,
} from "./lib/cms.mjs";
import {
  availableSlots,
  createBooking,
  updateBooking,
  quoteReservation,
  createReservation,
  updateReservation,
  createStripeCheckout,
  verifyStripeWebhook,
  applyStripeEvent,
} from "./lib/booking.mjs";

const root = dirname(fileURLToPath(import.meta.url)),
  publicRoot = resolve(root, "public"),
  adminRoot = resolve(root, "admin");
const template = await readFile(resolve(publicRoot, "index.html"), "utf8");
const seed = JSON.parse(
  await readFile(resolve(publicRoot, "data/properties.json"), "utf8"),
);
const schema = contentSchema(template),
  stock = await listStock(publicRoot);
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
};
const baseHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(),microphone=(),geolocation=()",
  "X-Frame-Options": "SAMEORIGIN",
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data: https://www.facebook.com https://www.google-analytics.com; style-src 'self' 'unsafe-inline'; script-src 'self' https://www.googletagmanager.com https://connect.facebook.net; font-src 'self'; connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com https://www.facebook.com; frame-ancestors 'self'; base-uri 'self'; form-action 'self' https://checkout.stripe.com; object-src 'none'",
};
const send = (
  res,
  status,
  body,
  contentType = "application/json; charset=utf-8",
  extra = {},
) => {
  res.writeHead(status, {
    ...baseHeaders,
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    ...extra,
  });
  res.end(
    contentType.startsWith("application/json") ? JSON.stringify(body) : body,
  );
};
const json = (res, status, body, extra) =>
  send(res, status, body, "application/json; charset=utf-8", extra);
function safeEqual(a, b) {
  const x = Buffer.from(String(a)),
    y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
async function rawBody(req, limit = 15000) {
  let n = 0;
  const chunks = [];
  for await (const chunk of req) {
    n += chunk.length;
    if (n > limit) throw err("Request is too large.", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function body(req, limit = 15000) {
  if (!req.headers["content-type"]?.startsWith("application/json"))
    throw err("JSON is required.", 415);
  try {
    return JSON.parse((await rawBody(req, limit)).toString("utf8"));
  } catch (e) {
    if (e.statusCode) throw e;
    throw err("Invalid JSON.");
  }
}
const cleanStatus = (x) => String(x || "");
const record = (db, action, detail = "") => {
  db.audit.unshift({
    id: randomUUID(),
    action,
    detail: String(detail).slice(0, 180),
    at: new Date().toISOString(),
  });
  db.audit.length = Math.min(db.audit.length, 250);
};
const safeOrigin = (req, env) => {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const u = new URL(origin);
    return (
      u.host === req.headers.host ||
      (env.APP_BASE_URL && u.origin === new URL(env.APP_BASE_URL).origin)
    );
  } catch {
    return false;
  }
};
function publicReceipt(item) {
  return {
    id: item.id,
    reference: item.id.slice(0, 8).toUpperCase(),
    status: item.status,
    propertyName: item.propertyName,
    date: item.date,
    time: item.time,
    timeZone: item.timeZone,
    quote: item.quote,
    paymentStatus: item.paymentStatus,
  };
}

export async function createServer({
  dataDir = process.env.DATA_DIR || resolve(root, "data"),
  env = process.env,
  fetchImpl = fetch,
  smtpFactory = nodemailer.createTransport,
} = {}) {
  const store = await new Store(dataDir, createInitial(seed, template)).init(),
    secret = await store.secret(env.CMS_SECRET);
  const sessions = new Map(),
    rate = new Map(),
    salt = randomBytes(32);
  const adminEmail = String(env.ADMIN_EMAIL || "")
      .trim()
      .toLowerCase(),
    rawPassword = env.ADMIN_PASSWORD || "";
  const adminEnabled = !!adminEmail && rawPassword.length >= 12;
  const passwordHash = adminEnabled
    ? scryptSync(rawPassword, salt, 64)
    : randomBytes(64);
  const cookieSecure = (env.APP_BASE_URL || "").startsWith("https://");
  const cookie = (id, maxAge = 28800) =>
    `arq_session=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${cookieSecure ? "; Secure" : ""}`;
  function session(req) {
    const id = (req.headers.cookie || "")
      .split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith("arq_session="))
      ?.split("=")[1];
    const current = sessions.get(id);
    if (!current || current.expires < Date.now()) {
      if (id) sessions.delete(id);
      return null;
    }
    return { ...current, id };
  }
  function limited(req, kind, max, period) {
    const key = kind + ":" + req.socket.remoteAddress,
      now = Date.now();
    for (const [k, v] of rate) if (now - v.start > v.period) rate.delete(k);
    const entry = rate.get(key) || { start: now, count: 0, period };
    if (entry.count >= max) return true;
    entry.count++;
    rate.set(key, entry);
    return false;
  }
  function requireAdmin(req, mutate = false) {
    const current = session(req);
    if (!current) throw err("Sign in to continue.", 401);
    if (
      mutate &&
      (!safeOrigin(req, env) ||
        !safeEqual(req.headers["x-csrf-token"] || "", current.csrf))
    )
      throw err("Invalid security token.", 403);
    return current;
  }
  async function mail(recordType, item, test = false) {
    const db = store.snapshot(),
      s = db.settings.smtp;
    if (!test && (db.settings.demoMode || !s.enabled)) return "disabled";
    if (!s.host || !s.from || !s.notify)
      throw err("Complete SMTP host, sender and notification settings.", 400);
    const transport = smtpFactory({
      host: s.host,
      port: s.port,
      secure: s.secure,
      requireTLS: !s.secure,
      auth: s.user
        ? { user: s.user, pass: unseal(s.passwordCipher, secret) }
        : undefined,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
    });
    try {
      if (test) {
        await transport.verify();
        await transport.sendMail({
          from: s.from,
          to: s.notify,
          subject: "Arqvella SMTP test",
          text: "SMTP connection test succeeded. This email was requested from the Arqvella admin dashboard.",
        });
      } else
        await transport.sendMail({
          from: s.from,
          to: s.notify,
          subject: "Arqvella " + recordType + " request",
          text: `New ${recordType} request\nReference: ${item.id}\nProperty: ${item.propertyName || "General enquiry"}\nName: ${item.name}\nEmail: ${item.email}\nPhone: ${item.phone || ""}\n${item.date ? item.date + " " + item.time : ""}\nOpen the admin dashboard for details.`,
        });
      return "sent";
    } finally {
      transport.close?.();
    }
  }
  async function notify(recordType, item) {
    try {
      return await mail(recordType, item);
    } catch {
      return "failed";
    }
  }
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost"),
        path = decodeURIComponent(url.pathname),
        method = req.method;
      if (path === "/api/admin/login" && method === "POST") {
        if (!safeOrigin(req, env)) throw err("Origin not allowed.", 403);
        if (!adminEnabled)
          throw err(
            "Admin is disabled. Configure ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) on the server.",
            503,
          );
        if (limited(req, "login", 8, 15 * 60 * 1000))
          throw err("Too many sign-in attempts. Try later.", 429);
        const input = await body(req);
        if (typeof input.password !== "string" || input.password.length > 512)
          throw err("Invalid credentials.", 401);
        const candidate = scryptSync(input.password, salt, 64);
        if (
          String(input.email || "")
            .trim()
            .toLowerCase() !== adminEmail ||
          !timingSafeEqual(candidate, passwordHash)
        )
          throw err("Invalid credentials.", 401);
        for (const [k, v] of sessions)
          if (v.expires < Date.now()) sessions.delete(k);
        const id = randomBytes(32).toString("hex"),
          csrf = randomBytes(24).toString("hex");
        sessions.set(id, {
          csrf,
          expires: Date.now() + 28800000,
          email: adminEmail,
        });
        return json(res, 200, { ok: true, csrf }, { "Set-Cookie": cookie(id) });
      }
      if (path.startsWith("/api/admin/")) {
        const current = requireAdmin(req, !["GET", "HEAD"].includes(method));
        if (path === "/api/admin/session" && method === "GET")
          return json(res, 200, { csrf: current.csrf, email: current.email });
        if (path === "/api/admin/logout" && method === "POST") {
          sessions.delete(current.id);
          return json(res, 200, { ok: true }, { "Set-Cookie": cookie("", 0) });
        }
        if (path === "/api/admin/state" && method === "GET") {
          const db = store.snapshot();
          return json(res, 200, {
            ...db,
            settings: adminSettings(db),
            schema,
            stock,
            configured: {
              admin: true,
              stripe:
                !!env.STRIPE_SECRET_KEY &&
                !!env.STRIPE_WEBHOOK_SECRET &&
                !!env.APP_BASE_URL,
              livePayments: env.PAYMENTS_LIVE === "true",
            },
          });
        }
        if (path === "/api/admin/properties" && method === "POST") {
          const input = await body(req, 30000);
          const result = await store.transaction((db) => {
            const p = verifyProperty(input, db);
            db.properties.push(p);
            record(db, "Property created", p.name);
            return p;
          });
          return json(res, 201, result);
        }
        if (
          path.startsWith("/api/admin/properties/") &&
          ["PUT", "DELETE"].includes(method)
        ) {
          const id = path.split("/").at(-1);
          const input = method === "PUT" ? await body(req, 30000) : null;
          return json(
            res,
            200,
            await store.transaction((db) => {
              const index = db.properties.findIndex((p) => p.id === id);
              if (index < 0) throw err("Property not found.", 404);
              if (method === "DELETE") {
                if (
                  db.bookings.some((b) => b.propertyId === id) ||
                  db.reservations.some((b) => b.propertyId === id)
                )
                  throw err(
                    "Archive this property rather than delete its booking history.",
                    409,
                  );
                const p = db.properties.splice(index, 1)[0];
                record(db, "Property deleted", p.name);
                return { ok: true };
              }
              const p = verifyProperty(input, db, id);
              db.properties[index] = p;
              record(db, "Property updated", p.name);
              return p;
            }),
          );
        }
        if (path === "/api/admin/pages" && method === "POST") {
          const input = await body(req, 40000);
          return json(
            res,
            201,
            await store.transaction((db) => {
              const page = verifyPage(input, db);
              db.pages.push(page);
              record(db, "Page created", page.title);
              return page;
            }),
          );
        }
        if (
          path.startsWith("/api/admin/pages/") &&
          ["PUT", "DELETE"].includes(method)
        ) {
          const id = path.split("/").at(-1),
            input = method === "PUT" ? await body(req, 40000) : null;
          return json(
            res,
            200,
            await store.transaction((db) => {
              const i = db.pages.findIndex((p) => p.id === id);
              if (i < 0) throw err("Page not found.", 404);
              const old = db.pages[i];
              if (method === "DELETE") {
                if (old.core) throw err("Core pages cannot be deleted.", 409);
                db.pages.splice(i, 1);
                record(db, "Page deleted", old.title);
                return { ok: true };
              }
              const p = verifyPage(input, db, old);
              db.pages[i] = p;
              record(db, "Page settings updated", p.title);
              return p;
            }),
          );
        }
        if (path === "/api/admin/content" && method === "PUT") {
          const input = await body(req, 250000);
          return json(
            res,
            200,
            await store.transaction((db) => {
              saveContent(db, input, schema);
              record(db, "Homepage content updated");
              return { ok: true };
            }),
          );
        }
        if (path === "/api/admin/settings" && method === "PUT") {
          const input = await body(req, 25000);
          return json(
            res,
            200,
            await store.transaction((db) => {
              const saved = updateSettings(db, input, secret);
              record(db, "Site settings updated");
              return saved;
            }),
          );
        }
        if (path === "/api/admin/media" && method === "POST") {
          const input = await body(req, 7800000);
          return json(res, 201, await uploadMedia(store, input));
        }
        if (path.startsWith("/api/admin/media/") && method === "DELETE") {
          await removeMedia(store, path.split("/").at(-1));
          return json(res, 200, { ok: true });
        }
        if (path === "/api/admin/smtp/test" && method === "POST") {
          if (limited(req, "smtp", 5, 60000))
            throw err("Too many SMTP tests.", 429);
          try {
            await mail("test", {}, true);
            return json(res, 200, {
              ok: true,
              message:
                "Connection verified and test message accepted by the SMTP server.",
            });
          } catch (e) {
            throw err(
              e.statusCode
                ? e.message
                : "SMTP test failed. Check hostname, TLS, port and credentials.",
              502,
            );
          }
        }
        if (path.startsWith("/api/admin/bookings/") && method === "PUT") {
          const input = await body(req);
          return json(
            res,
            200,
            await store.transaction((db) => {
              const item = updateBooking(
                db,
                path.split("/").at(-1),
                cleanStatus(input.status),
              );
              record(db, "Viewing status updated", item.id);
              return item;
            }),
          );
        }
        if (path.startsWith("/api/admin/reservations/") && method === "PUT") {
          const input = await body(req);
          return json(
            res,
            200,
            await store.transaction((db) => {
              const item = updateReservation(
                db,
                path.split("/").at(-1),
                cleanStatus(input.status),
              );
              record(db, "Reservation status updated", item.id);
              return item;
            }),
          );
        }
        if (path.startsWith("/api/admin/enquiries/") && method === "PUT") {
          const input = await body(req);
          if (!["new", "contacted", "closed"].includes(input.status))
            throw err("Invalid status.");
          return json(
            res,
            200,
            await store.transaction((db) => {
              const item = db.enquiries.find(
                (x) => x.id === path.split("/").at(-1),
              );
              if (!item) throw err("Enquiry not found.", 404);
              item.status = input.status;
              record(db, "Enquiry status updated", item.id);
              return item;
            }),
          );
        }
        if (path === "/api/admin/backup" && method === "GET") {
          const db = store.snapshot();
          db.settings = adminSettings(db);
          return json(res, 200, db, {
            "Content-Disposition": "attachment; filename=arqvella-backup.json",
          });
        }
        return json(res, 404, { error: "Admin endpoint not found." });
      }
      const db = store.snapshot();
      if (path === "/api/public/config" && method === "GET")
        return json(res, 200, {
          ...publicSettings(db),
          backend: true,
          paymentEnabled:
            !db.settings.demoMode &&
            db.settings.payment.enabled &&
            !!env.STRIPE_SECRET_KEY &&
            !!env.APP_BASE_URL &&
            !!env.STRIPE_WEBHOOK_SECRET &&
            env.PAYMENTS_ENABLED !== "false",
        });
      if (path === "/api/properties" && method === "GET")
        return json(res, 200, {
          properties: filterProperties(
            publicProperties(db),
            Object.fromEntries(url.searchParams),
          ),
          demo: db.settings.demoMode,
        });
      if (path === "/data/properties.json" && method === "GET")
        return json(res, 200, publicProperties(db));
      if (path === "/api/availability" && method === "GET")
        return json(res, 200, {
          slots: availableSlots(
            db,
            url.searchParams.get("propertyId"),
            url.searchParams.get("date"),
          ),
          timeZone: "Asia/Dubai",
        });
      if (path === "/api/quote" && method === "GET")
        return json(res, 200, {
          quote: quoteReservation(db, url.searchParams.get("propertyId")),
          demo: db.settings.demoMode,
        });
      if (path === "/api/enquiry" && method === "POST") {
        if (!safeOrigin(req, env) || limited(req, "enquiry", 15, 60000))
          throw err("Request not allowed. Please try later.", 429);
        const input = await body(req);
        if (!validEnquiry(input, publicProperties(db)))
          throw err("Please check your enquiry details.");
        const item = await store.transaction((state) => {
          const p = state.properties.find((x) => x.id === input.property);
          const item = {
            id: randomUUID(),
            name: input.name.trim(),
            email: input.email.trim(),
            propertyId: input.property,
            propertyName: p?.name || "General enquiry",
            message: input.message,
            consent: true,
            status: "new",
            demo: state.settings.demoMode,
            createdAt: new Date().toISOString(),
          };
          state.enquiries.push(item);
          return item;
        });
        const notification = await notify("enquiry", item);
        return json(res, 200, {
          reference: item.id.slice(0, 8).toUpperCase(),
          demo: db.settings.demoMode,
          notification,
        });
      }
      if (path === "/api/bookings" && method === "POST") {
        if (!safeOrigin(req, env) || limited(req, "booking", 12, 60000))
          throw err("Request not allowed. Please try later.", 429);
        const input = await body(req);
        if (input.consent !== true) throw err("Confirm the viewing terms.");
        const item = await store.transaction((state) => {
          const b = createBooking(state, input);
          b.demo = state.settings.demoMode;
          return b;
        });
        const notification = await notify("viewing", item);
        return json(res, 201, {
          booking: publicReceipt(item),
          demo: db.settings.demoMode,
          notification,
        });
      }
      if (path === "/api/reservations" && method === "POST") {
        if (!safeOrigin(req, env) || limited(req, "reservation", 8, 60000))
          throw err("Request not allowed. Please try later.", 429);
        const input = await body(req);
        const item = await store.transaction((state) => {
          const r = createReservation(state, input);
          r.demo = state.settings.demoMode;
          return r;
        });
        let checkout = null,
          paymentError = "";
        if (!db.settings.demoMode && db.settings.payment.enabled) {
          try {
            checkout = await createStripeCheckout(
              item,
              { payments: { enabled: true } },
              env,
              fetchImpl,
            );
            if (checkout)
              await store.transaction((state) => {
                const r = state.reservations.find((x) => x.id === item.id);
                r.stripeSessionId = checkout.id;
                r.stripeLiveMode = checkout.liveMode;
              });
          } catch (e) {
            paymentError = e.message;
          }
        }
        const notification = await notify("reservation", item);
        return json(res, 201, {
          reservation: publicReceipt(item),
          checkoutUrl: checkout?.url || null,
          paymentError,
          demo: db.settings.demoMode,
          notification,
        });
      }
      if (path === "/api/stripe/webhook" && method === "POST") {
        if (!env.STRIPE_WEBHOOK_SECRET)
          throw err("Payment webhooks are not configured.", 503);
        const event = verifyStripeWebhook(
          await rawBody(req, 250000),
          req.headers["stripe-signature"],
          env.STRIPE_WEBHOOK_SECRET,
        );
        const outcome = await store.transaction((state) =>
          applyStripeEvent(state, event),
        );
        return json(res, 200, { received: true, applied: outcome.applied });
      }
      if (!["GET", "HEAD"].includes(method))
        throw err("Method not allowed.", 405);
      if (path === "/admin" || path === "/admin/") {
        const filename = session(req) ? "index.html" : "login.html";
        return send(
          res,
          200,
          await readFile(join(adminRoot, filename)),
          "text/html; charset=utf-8",
        );
      }
      if (path.startsWith("/admin/assets/")) {
        const file = resolve(adminRoot, "." + path.slice("/admin".length));
        if (!file.startsWith(adminRoot + sep)) throw err("Forbidden", 403);
        if (path.endsWith("admin.js") && !session(req))
          throw err("Sign in to continue.", 401);
        return send(
          res,
          200,
          await readFile(file),
          types[extname(file)] || "application/octet-stream",
        );
      }
      if (path.startsWith("/media/")) {
        const filename = path.slice("/media/".length),
          entry = db.media.find((m) => m.filename === filename);
        if (!entry || !/^[-a-z0-9]+\.(jpg|png|webp)$/.test(filename))
          throw err("Image not found.", 404);
        return send(
          res,
          200,
          await readFile(join(store.dir, "uploads", filename)),
          entry.mime,
          { "Cache-Control": "public, max-age=86400" },
        );
      }
      if (path === "/robots.txt")
        return send(
          res,
          200,
          db.settings.noindex || db.settings.demoMode
            ? "User-agent: *\nDisallow: /\n"
            : "User-agent: *\nDisallow: /admin\nDisallow: /api/admin\n",
          "text/plain; charset=utf-8",
        );
      if (path === "/sitemap.xml") {
        const xmlEsc = (x) =>
          String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;");
        const locations =
          db.settings.siteUrl && !db.settings.noindex && !db.settings.demoMode
            ? [
                ...db.pages
                  .filter((p) => p.status === "published" && p.indexable)
                  .map((p) => p.path),
                ...publicProperties(db).map(
                  (p) => "/properties/" + p.slug + "/",
                ),
              ]
            : [];
        return send(
          res,
          200,
          `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locations.map((p) => "<url><loc>" + xmlEsc(db.settings.siteUrl + p) + "</loc></url>").join("")}</urlset>`,
          "application/xml; charset=utf-8",
        );
      }
      if (path === "/" || path === "/index.html" || !extname(path)) {
        const rendered = renderPublic(
          template,
          db,
          path === "/index.html" ? "/" : path,
        );
        if (rendered)
          return send(res, 200, rendered, "text/html; charset=utf-8");
      }
      const file = resolve(publicRoot, "." + path);
      if (!file.startsWith(publicRoot + sep)) throw err("Forbidden", 403);
      try {
        const data = await readFile(file);
        return send(
          res,
          200,
          method === "HEAD" ? Buffer.alloc(0) : data,
          types[extname(file)] || "application/octet-stream",
          { "Cache-Control": "public, max-age=3600" },
        );
      } catch (e) {
        if (e.code === "ENOENT" || e.code === "EISDIR")
          throw err("Not found", 404);
        throw e;
      }
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      const httpStatus =
        error.statusCode || (error.code === "ENOENT" ? 404 : 500);
      if (httpStatus === 500)
        console.error("Request failed:", error.name, error.message);
      return json(res, httpStatus, {
        error:
          httpStatus === 500 && !error.statusCode
            ? "Server error."
            : error.message,
      });
    }
  });
  server.cmsStore = store;
  return server;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    if (typeof process.loadEnvFile === "function")
      process.loadEnvFile(resolve(root, ".env"));
  } catch (e) {
    if (e.code !== "ENOENT")
      console.warn("Environment file could not be read.");
  }
  const port = Number(process.env.PORT || 3000);
  const server = await createServer();
  server.listen(port, "0.0.0.0", () =>
    console.log(`Arqvella Estates listening on port ${port}; admin at /admin`),
  );
}
