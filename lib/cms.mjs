import {
  readFile,
  writeFile,
  mkdir,
  rename,
  readdir,
  unlink,
} from "node:fs/promises";
import { resolve, join, basename } from "node:path";
import {
  randomBytes,
  randomUUID,
  createHash,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { load } from "cheerio";

export const corePages = {
  home: {
    path: "/",
    title: "Arqvella Estates | A Higher Standard of Home",
    description:
      "Explore exceptional residences, villas and penthouses with Arqvella Estates.",
    sections: [],
  },
  properties: {
    path: "/properties/",
    title: "Properties | Arqvella Estates",
    description: "Search, shortlist and compare homes.",
    sections: ["finder", "properties", "contact"],
  },
  communities: {
    path: "/communities/",
    title: "Communities | Arqvella Estates",
    description: "Discover the character of Dubai’s communities.",
    sections: ["communities", "editorial", "properties", "contact"],
  },
  about: {
    path: "/about/",
    title: "About | Arqvella Estates",
    description: "A considered approach to real estate.",
    sections: ["about", "services", "process", "advisory", "contact"],
  },
  journal: {
    path: "/journal/",
    title: "Journal | Arqvella Estates",
    description: "Property discovery and architecture guides.",
    sections: ["journal", "faq", "contact"],
  },
  contact: {
    path: "/contact/",
    title: "Contact | Arqvella Estates",
    description: "Request information or arrange a viewing.",
    sections: ["contact", "faq"],
  },
};
const sectionNames = [
  "home",
  "finder",
  "about",
  "properties",
  "spotlight",
  "communities",
  "editorial",
  "services",
  "process",
  "advisory",
  "journal",
  "faq",
  "contact",
];
const fieldsSelector =
  "h1,h2,h3,p,summary,.eyebrow,.intro-values span,.community-card strong,.community-card small,.community-link,.detail-lines span,.detail-lines small,.spotlight-specs strong,.spotlight-specs span,a.btn,button.btn";
const forbiddenContent = new Set(["finder"]);
const defaultSettings = {
  brandName: "ARQVELLA",
  brandSub: "ESTATES",
  logo: "/assets/logo.svg",
  favicon: "/assets/logo.svg",
  colors: {
    primary: "#17251f",
    accent: "#c8aa78",
    background: "#f8f6f0",
    text: "#222923",
  },
  siteUrl: "",
  demoMode: true,
  noindex: true,
  analytics: { gaId: "", pixelId: "", enabled: false },
  pricing: { depositPercent: 1, serviceFee: 0 },
  booking: {
    slots: ["10:00", "11:00", "12:00", "14:00", "15:00", "16:00", "17:00"],
    daysAhead: 90,
  },
  smtp: {
    enabled: false,
    host: "",
    port: 587,
    secure: false,
    user: "",
    from: "",
    notify: "",
    passwordCipher: "",
  },
  payment: { enabled: false },
  contactEmail: "",
  contactPhone: "",
};

export const slugify = (s) =>
  String(s)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100);
export function clean(value, max = 200, required = false) {
  if (value === undefined || value === null) value = "";
  if (
    typeof value !== "string" ||
    value.length > max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
  )
    throw err("Invalid text value.");
  const v = value.trim();
  if (required && !v) throw err("Required text is missing.");
  return v;
}
export function err(message, statusCode = 400) {
  const e = new Error(message);
  e.statusCode = statusCode;
  return e;
}
export function num(value, min, max, required = true) {
  if ((value === "" || value == null) && !required) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max)
    throw err("Invalid numeric value.");
  return n;
}
export function safeAsset(value, db) {
  const path = clean(value, 300);
  if (!path) return "";
  if (/^\/assets\/(?:photos\/[a-z0-9-]+\.jpg|logo\.svg)$/u.test(path))
    return path;
  if (db.media.some((m) => m.url === path)) return path;
  throw err("Choose an image from the media library.");
}
const textValue = (node) => node.text().replace(/\s+/g, " ").trim();
function identifySections($) {
  const sections = $("main > section").toArray();
  sections.forEach((el, i) =>
    $(el).attr("data-cms-section", sectionNames[i] || `section-${i + 1}`),
  );
  return sections;
}
export function contentSchema(template) {
  const $ = load(template),
    sections = identifySections($);
  return sections.map((el, i) => {
    const key = sectionNames[i] || `section-${i + 1}`;
    const nodes = $(el)
      .find(fieldsSelector)
      .toArray()
      .filter(
        (n) =>
          !$(n).closest("form,#property-grid,#active-filters,#results-count")
            .length,
      );
    const fields = forbiddenContent.has(key)
      ? []
      : nodes.map((n, j) => ({
          id: `${key}.text.${j}`,
          kind: "text",
          label: `${n.tagName.toUpperCase()} · ${textValue($(n)).slice(0, 55)}`,
          value: textValue($(n)),
        }));
    const images = $(el)
      .find("img")
      .toArray()
      .map((n, j) => ({
        id: `${key}.image.${j}`,
        kind: "image",
        label: $(n).attr("alt") || `Image ${j + 1}`,
        value: $(n).attr("src") || "",
      }))
      .filter((f) => f.value.startsWith("/assets/photos/"));
    return {
      key,
      label: key.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()),
      fields: [...fields, ...images],
      order: i,
      visible: true,
    };
  });
}
export function createInitial(properties, template) {
  const pages = Object.entries(corePages).map(([id, p]) => ({
    id,
    slug: id === "home" ? "home" : id,
    path: p.path,
    title: id === "home" ? "Home" : id[0].toUpperCase() + id.slice(1),
    seoTitle: p.title,
    seoDescription: p.description,
    keywords: "",
    ogImage: "/assets/photos/hero.jpg",
    indexable: false,
    status: "published",
    showInNav: false,
    body: "",
    core: true,
  }));
  return {
    version: 1,
    properties: properties.map((p) => ({
      ...p,
      status: "published",
      deposit: null,
      seoTitle: "",
      seoDescription: "",
      slug: p.id,
    })),
    pages,
    content: {},
    sections: contentSchema(template).map((s) => ({
      key: s.key,
      order: s.order,
      visible: true,
    })),
    settings: structuredClone(defaultSettings),
    media: [],
    bookings: [],
    reservations: [],
    enquiries: [],
    audit: [],
  };
}
export class Store {
  constructor(dir, initial) {
    this.dir = resolve(dir);
    this.file = join(this.dir, "cms.json");
    this.initial = initial;
    this.queue = Promise.resolve();
  }
  async init() {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    await mkdir(join(this.dir, "uploads"), { recursive: true, mode: 0o700 });
    try {
      this.db = JSON.parse(await readFile(this.file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      this.db = structuredClone(this.initial);
      await this.persist(this.db);
    }
    return this;
  }
  async persist(db) {
    const tmp = this.file + "." + randomUUID() + ".tmp";
    await writeFile(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
    await rename(tmp, this.file);
  }
  snapshot() {
    return structuredClone(this.db);
  }
  transaction(mutator) {
    const job = this.queue.then(async () => {
      const next = this.snapshot();
      const result = await mutator(next);
      await this.persist(next);
      this.db = next;
      return result;
    });
    this.queue = job.catch(() => {});
    return job;
  }
  async secret(envSecret) {
    if (envSecret) {
      if (envSecret.length < 32)
        throw err("CMS_SECRET must be at least 32 characters.", 500);
      return createHash("sha256").update(envSecret).digest();
    }
    const file = join(this.dir, ".secret");
    try {
      return createHash("sha256")
        .update(await readFile(file))
        .digest();
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    const value = randomBytes(32);
    try {
      await writeFile(file, value, { mode: 0o600, flag: "wx" });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    return createHash("sha256")
      .update(await readFile(file))
      .digest();
  }
}
export function seal(value, key) {
  if (!value) return "";
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}
export function unseal(value, key) {
  if (!value) return "";
  const b = Buffer.from(value, "base64"),
    decipher = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
  decipher.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([
    decipher.update(b.subarray(28)),
    decipher.final(),
  ]).toString("utf8");
}
export function publicProperties(db) {
  return db.properties.filter((p) => p.status === "published");
}
export function publicSettings(db) {
  const s = db.settings;
  return {
    brandName: s.brandName,
    brandSub: s.brandSub,
    logo: s.logo,
    favicon: s.favicon,
    colors: s.colors,
    demoMode: s.demoMode,
    analytics: s.analytics,
    booking: s.booking,
    pricing: s.pricing,
    contactEmail: s.contactEmail,
    contactPhone: s.contactPhone,
    paymentEnabled: !s.demoMode && s.payment.enabled,
    pages: db.pages
      .filter((p) => !p.core && p.status === "published" && p.showInNav)
      .map((p) => ({ title: p.title, path: p.path })),
  };
}
export function adminSettings(db) {
  const s = structuredClone(db.settings);
  s.smtp.passwordSet = !!s.smtp.passwordCipher;
  delete s.smtp.passwordCipher;
  return s;
}
export function verifyProperty(input, db, oldId) {
  const name = clean(input.name, 130, true),
    slug = slugify(input.slug || name);
  if (!slug || db.properties.some((p) => p.slug === slug && p.id !== oldId))
    throw err("Choose a unique property slug.", 409);
  if (!["Buy", "Rent"].includes(input.purpose))
    throw err("Choose Buy or Rent.");
  const image = safeAsset(
    String(input.image || "").startsWith("/")
      ? input.image
      : "/assets/photos/" + String(input.image || ""),
    db,
  );
  if (!image) throw err("Select a property image.");
  return {
    id: oldId || randomUUID(),
    slug,
    name,
    type: clean(input.type, 60, true),
    area: clean(input.area, 100, true),
    purpose: input.purpose,
    price: num(input.price, 1, 100000000000),
    deposit: num(input.deposit, 0, 100000000000, false),
    beds: Math.round(num(input.beds, 0, 100)),
    baths: Math.round(num(input.baths, 0, 100)),
    size: Math.round(num(input.size, 1, 10000000)),
    image,
    alt: clean(input.alt, 220) || name,
    tag: clean(input.tag, 90),
    description: clean(input.description, 3000, true),
    features: (Array.isArray(input.features)
      ? input.features
      : clean(input.features, 3000).split("\n")
    )
      .map((v) => clean(v, 120))
      .filter(Boolean)
      .slice(0, 30),
    status: ["draft", "published", "archived"].includes(input.status)
      ? input.status
      : "draft",
    seoTitle: clean(input.seoTitle, 160),
    seoDescription: clean(input.seoDescription, 350),
  };
}
export function verifyPage(input, db, old) {
  const title = clean(input.title, 120, true),
    slug = old?.core ? old.slug : slugify(input.slug || title);
  if (
    !slug ||
    (Object.keys(corePages).includes(slug) && !old?.core) ||
    db.pages.some((p) => p.slug === slug && p.id !== old?.id)
  )
    throw err("Choose a unique page slug.", 409);
  return {
    id: old?.id || randomUUID(),
    slug,
    path: old?.core ? old.path : "/page/" + slug + "/",
    title,
    seoTitle:
      clean(input.seoTitle, 160) || title + " | " + db.settings.brandName,
    seoDescription: clean(input.seoDescription, 350),
    keywords: clean(input.keywords, 350),
    ogImage: safeAsset(input.ogImage || "", db),
    indexable: !!input.indexable,
    status: old?.core
      ? "published"
      : input.status === "published"
        ? "published"
        : "draft",
    showInNav: !!input.showInNav,
    body: clean(input.body, 18000),
    core: !!old?.core,
  };
}
export function saveContent(db, input, schema) {
  const validFields = new Map(
    schema.flatMap((s) => s.fields.map((f) => [f.id, f])),
  );
  const content = { ...db.content };
  for (const [id, value] of Object.entries(input.values || {})) {
    const f = validFields.get(id);
    if (!f) continue;
    if (value === null || value === "") {
      delete content[id];
      continue;
    }
    content[id] =
      f.kind === "image" ? safeAsset(value, db) : clean(value, 5000);
  }
  db.content = content;
  if (Array.isArray(input.sections)) {
    const seen = new Set();
    const next = input.sections
      .filter(
        (s) =>
          schema.some((f) => f.key === s.key) &&
          !seen.has(s.key) &&
          seen.add(s.key),
      )
      .map((s, i) => ({ key: s.key, visible: !!s.visible, order: i }));
    for (const original of db.sections)
      if (!seen.has(original.key))
        next.push({ ...original, order: next.length });
    db.sections = next;
  }
}
export function updateSettings(db, input, secret) {
  const old = db.settings,
    s = structuredClone(old);
  if (input.brandName !== undefined)
    s.brandName = clean(input.brandName, 60, true);
  if (input.brandSub !== undefined)
    s.brandSub = clean(input.brandSub, 40, true);
  if (input.logo !== undefined)
    s.logo = safeAsset(input.logo, db) || "/assets/logo.svg";
  if (input.favicon !== undefined)
    s.favicon = safeAsset(input.favicon, db) || "/assets/logo.svg";
  if (input.siteUrl !== undefined) {
    const raw = clean(input.siteUrl, 300);
    if (raw) {
      let u;
      try {
        u = new URL(raw);
      } catch {
        throw err("Enter a valid site URL.");
      }
      if (
        !["https:", "http:"].includes(u.protocol) ||
        u.username ||
        u.password ||
        u.pathname !== "/" ||
        u.search ||
        u.hash
      )
        throw err("Use a site origin such as https://example.com.");
      s.siteUrl = u.origin;
    } else s.siteUrl = "";
  }
  if (input.demoMode !== undefined) s.demoMode = !!input.demoMode;
  if (input.noindex !== undefined) s.noindex = !!input.noindex;
  if (input.colors)
    for (const key of Object.keys(s.colors)) {
      const color = input.colors[key];
      if (color !== undefined) {
        if (!/^#[0-9A-Fa-f]{6}$/.test(color))
          throw err("Enter valid hexadecimal colours.");
        s.colors[key] = color;
      }
    }
  for (const k of ["contactEmail", "contactPhone"])
    if (input[k] !== undefined) s[k] = clean(input[k], 150);
  if (s.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.contactEmail))
    throw err("Invalid contact email.");
  if (input.analytics) {
    const gaId = clean(input.analytics.gaId, 30),
      pixelId = clean(input.analytics.pixelId, 30);
    if (gaId && !/^G-[A-Z0-9]{4,20}$/.test(gaId))
      throw err("Enter a GA4 measurement ID beginning G-.");
    if (pixelId && !/^\d{8,25}$/.test(pixelId))
      throw err("Enter a numeric Meta Pixel ID.");
    s.analytics = { gaId, pixelId, enabled: !!input.analytics.enabled };
  }
  if (input.pricing)
    s.pricing = {
      depositPercent: num(input.pricing.depositPercent, 0.01, 100),
      serviceFee: num(input.pricing.serviceFee, 0, 10000000),
    };
  if (input.booking) {
    const slots = [
      ...new Set(
        (Array.isArray(input.booking.slots)
          ? input.booking.slots
          : clean(input.booking.slots, 1000).split(",")
        ).map((v) => clean(v, 10)),
      ),
    ]
      .filter(Boolean)
      .sort();
    if (
      !slots.length ||
      slots.some((x) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x))
    )
      throw err("Enter booking slots as HH:MM.");
    s.booking = {
      slots,
      daysAhead: Math.round(num(input.booking.daysAhead, 1, 365)),
    };
  }
  if (input.smtp) {
    const x = input.smtp,
      host = clean(x.host, 200);
    if (host && !/^[a-zA-Z0-9.-]+$/.test(host))
      throw err("Enter a valid SMTP hostname.");
    const from = clean(x.from, 200),
      notify = clean(x.notify, 200);
    if ([from, notify].some((v) => v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)))
      throw err("Enter valid sender and notification email addresses.");
    s.smtp = {
      enabled: !!x.enabled,
      host,
      port: Math.round(num(x.port, 1, 65535)),
      secure: !!x.secure,
      user: clean(x.user, 200),
      from,
      notify,
      passwordCipher: x.clearPassword
        ? ""
        : x.password
          ? seal(clean(x.password, 500), secret)
          : old.smtp.passwordCipher,
    };
    if (s.smtp.enabled && (!host || !from || !notify))
      throw err("SMTP host, sender and notification address are required.");
  }
  if (input.payment) s.payment = { enabled: !!input.payment.enabled };
  db.settings = s;
  return adminSettings(db);
}
export function imageType(buffer) {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    return ["jpg", "image/jpeg"];
  if (
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return ["png", "image/png"];
  if (
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  )
    return ["webp", "image/webp"];
  return null;
}
export async function uploadMedia(store, input) {
  const raw = clean(input.data, 7800000, true);
  if (!/^[A-Za-z0-9+/=]+$/.test(raw)) throw err("Invalid image data.");
  const buffer = Buffer.from(raw, "base64");
  if (buffer.length > 5 * 1024 * 1024)
    throw err("Image must be 5 MB or smaller.", 413);
  const type = imageType(buffer);
  if (!type) throw err("Only JPG, PNG and WebP are supported.");
  const [ext, mime] = type,
    id = randomUUID(),
    filename = id + "." + ext,
    original = clean(input.name, 180) || filename;
  const media = {
    id,
    filename,
    url: "/media/" + filename,
    name: original,
    mime,
    size: buffer.length,
    createdAt: new Date().toISOString(),
  };
  await writeFile(join(store.dir, "uploads", filename), buffer, {
    mode: 0o600,
    flag: "wx",
  });
  try {
    await store.transaction((db) => db.media.push(media));
  } catch (e) {
    await unlink(join(store.dir, "uploads", filename)).catch(() => {});
    throw e;
  }
  return media;
}
export async function removeMedia(store, id) {
  let target;
  await store.transaction((db) => {
    target = db.media.find((m) => m.id === id);
    if (!target) throw err("Image not found.", 404);
    if (
      JSON.stringify({
        properties: db.properties,
        pages: db.pages,
        content: db.content,
        logo: db.settings.logo,
        favicon: db.settings.favicon,
      }).includes(target.url)
    )
      throw err("This image is still in use.", 409);
    db.media = db.media.filter((m) => m.id !== id);
  });
  await unlink(join(store.dir, "uploads", basename(target.filename))).catch(
    () => {},
  );
}
export async function listStock(publicDir) {
  const files = await readdir(join(publicDir, "assets", "photos"));
  return files
    .filter((f) => /^[a-z0-9-]+\.jpg$/.test(f))
    .map((f) => ({
      id: f,
      name: f,
      url: "/assets/photos/" + f,
      bundled: true,
    }));
}

export function picturePath(path) {
  return path?.startsWith("/") ? path : "/assets/photos/" + path;
}
export function renderPublic(template, db, route = "/") {
  const $ = load(template);
  const s = db.settings,
    sections = identifySections($);
  const schema = contentSchema(template);
  for (const [i, el] of sections.entries()) {
    const key = sectionNames[i] || `section-${i + 1}`;
    if (!forbiddenContent.has(key))
      $(el)
        .find(fieldsSelector)
        .toArray()
        .filter(
          (n) =>
            !$(n).closest("form,#property-grid,#active-filters,#results-count")
              .length,
        )
        .forEach((n, j) => {
          const v = db.content[`${key}.text.${j}`];
          if (v !== undefined) $(n).text(v);
        });
    $(el)
      .find("img")
      .toArray()
      .forEach((n, j) => {
        const v = db.content[`${key}.image.${j}`];
        if (v) $(n).attr("src", v);
      });
  }
  const base = route.replace(/\/$/, "") || "/";
  const propertyPath = base.startsWith("/properties/")
    ? base.split("/")[2]
    : null;
  const property = propertyPath
    ? publicProperties(db).find(
        (p) => p.slug === propertyPath || p.id === propertyPath,
      )
    : null;
  const page = property
    ? null
    : db.pages.find(
        (p) =>
          p.status === "published" &&
          (p.path.replace(/\/$/, "") || "/") === base,
      );
  if (!page && !property) return null;
  const pageKey = page?.id || "property";
  $("title").text(
    property
      ? property.seoTitle || property.name + " | " + s.brandName
      : page.seoTitle,
  );
  $('meta[name="description"]').attr(
    "content",
    property
      ? property.seoDescription || property.description.slice(0, 300)
      : page.seoDescription,
  );
  $('meta[name="robots"]').attr(
    "content",
    s.noindex || s.demoMode || (!property && !page.indexable)
      ? "noindex, nofollow"
      : "index, follow",
  );
  $("head").append(
    $("<meta>")
      .attr("name", "keywords")
      .attr("content", page?.keywords || ""),
  );
  const ogImage = property ? picturePath(property.image) : page?.ogImage || "";
  $("head").append(
    $("<meta>").attr("property", "og:title").attr("content", $("title").text()),
    $("<meta>")
      .attr("property", "og:description")
      .attr("content", $('meta[name="description"]').attr("content") || ""),
    $("<meta>").attr("property", "og:type").attr("content", "website"),
  );
  if (s.siteUrl) {
    $("head").append(
      $("<link>")
        .attr("rel", "canonical")
        .attr("href", s.siteUrl + route),
    );
    if (ogImage)
      $("head").append(
        $("<meta>")
          .attr("property", "og:image")
          .attr("content", s.siteUrl + ogImage),
      );
  }
  $('link[rel="icon"]').attr("href", s.favicon);
  $(".brand img,.intro-stamp img,.contact-note img").attr("src", s.logo);
  $(".brand > span").each((_, el) => {
    $(el).text(s.brandName).append($("<small>").text(s.brandSub));
  });
  $(".contact-note > span")
    .contents()
    .filter((_, el) => el.type === "text")
    .first()
    .replaceWith(s.brandName + " " + s.brandSub);
  $("head").append(
    $("<style>").text(
      `:root{--forest:${s.colors.primary};--gold:${s.colors.accent};--paper:${s.colors.background};--ink:${s.colors.text}}`,
    ),
  );
  const navMap = {
    "#properties": "/properties/",
    "#communities": "/communities/",
    "#about": "/about/",
    "#journal": "/journal/",
    "#contact": "/contact/",
  };
  $("#navigation a").each((_, el) => {
    if (navMap[$(el).attr("href")])
      $(el).attr("href", navMap[$(el).attr("href")]);
  });
  $(".brand").attr("href", "/");
  $("#navigation a").each((_, el) => {
    const href = $(el).attr("href");
    if (href && (href.replace(/\/$/, "") || "/") === base)
      $(el).attr("aria-current", "page");
  });
  for (const pg of db.pages.filter(
    (p) => !p.core && p.showInNav && p.status === "published",
  ))
    $("#navigation")
      .find(".nav-save")
      .before($("<a>").attr("href", pg.path).text(pg.title));
  if (base !== "/") {
    $("body").addClass("inner-page");
    const keep = property ? ["contact"] : corePages[pageKey]?.sections || [];
    sections.forEach((el) => {
      if (!keep.includes($(el).attr("data-cms-section")))
        $(el).attr("hidden", "");
    });
    const banner = $("<section>").addClass("subpage-header");
    const wrap = $("<div>").addClass("wrap");
    wrap.append(
      $("<p>")
        .addClass("eyebrow")
        .text(property ? property.area : "ARQVELLA ESTATES"),
      $("<h1>").text(property ? property.name : page.title),
    );
    if (!property) wrap.append($("<p>").text(page.seoDescription));
    banner.append(wrap);
    $("main").prepend(banner);
    if (property) {
      const section = $("<section>").addClass("section property-full");
      const w = $("<div>").addClass("wrap");
      w.append(
        $("<img>")
          .addClass("property-full-image")
          .attr({
            src: picturePath(property.image),
            alt: property.alt || property.name,
          }),
      );
      w.append(
        $("<h2>").text(property.name),
        $("<p>")
          .addClass("full-price")
          .text(
            "AED " +
              property.price.toLocaleString("en-AE") +
              (property.purpose === "Rent" ? " / year" : ""),
          ),
        $("<p>").text(
          `${property.beds} bedrooms · ${property.baths} bathrooms · ${property.size.toLocaleString("en-US")} sq ft`,
        ),
        $("<p>").text(property.description),
      );
      const ul = $("<ul>");
      for (const value of property.features) ul.append($("<li>").text(value));
      w.append(
        ul,
        $("<button>")
          .addClass("btn btn-dark")
          .attr({ type: "button", "data-book-view": property.id })
          .text("Schedule a Viewing"),
        $("<button>")
          .addClass("btn btn-gold")
          .attr({ type: "button", "data-reserve": property.id })
          .text("Reservation Checkout"),
      );
      section.append(w);
      banner.after(section);
    } else if (page.body) {
      const block = $("<section>").addClass("section custom-page");
      const w = $("<div>").addClass("wrap");
      page.body
        .split(/\n+/)
        .filter(Boolean)
        .forEach((line) => w.append($("<p>").text(line)));
      block.append(w);
      banner.after(block);
    }
  }
  // Preserve referenced elements for event listeners, while hidden sections are removed from the visual flow.
  const map = new Map(db.sections.map((x) => [x.key, x]));
  for (const el of sections) {
    const row = map.get($(el).attr("data-cms-section"));
    if (row?.visible === false) $(el).attr("hidden", "");
  }
  if (base === "/") {
    for (const el of [...sections].sort(
      (a, b) =>
        (map.get($(a).attr("data-cms-section"))?.order ?? 0) -
        (map.get($(b).attr("data-cms-section"))?.order ?? 0),
    ))
      $("main").append(el);
  }
  if (s.contactEmail || s.contactPhone) {
    const d = $("<div>").addClass("cms-contact");
    if (s.contactEmail)
      d.append(
        $("<a>")
          .attr("href", "mailto:" + s.contactEmail)
          .text(s.contactEmail),
      );
    if (s.contactPhone)
      d.append(
        $("<a>")
          .attr("href", "tel:" + s.contactPhone.replace(/[^+\d]/g, ""))
          .text(s.contactPhone),
      );
    $(".footer-grid > div").last().append(d);
  }
  return $.html();
}
