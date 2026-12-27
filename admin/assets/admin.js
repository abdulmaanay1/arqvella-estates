const $ = (s) => document.querySelector(s);
const e = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (n) =>
  "AED " + Number(n || 0).toLocaleString("en-AE", { maximumFractionDigits: 2 });
const date = (v) => (v ? new Date(v).toLocaleString() : "—");
const badge = (s) => `<span class="badge ${e(s)}">${e(s)}</span>`;
const button = (label, action, id = "", cls = "secondary") =>
  `<button type="button" class="tiny-button ${cls}" data-action="${action}" data-id="${e(id)}">${e(label)}</button>`;
const field = (
  label,
  name,
  value = "",
  type = "text",
  extra = "",
  full = false,
) =>
  `<label class="field ${full ? "full" : ""}">${e(label)}<input type="${type}" name="${e(name)}" value="${e(value)}" ${extra}></label>`;
const area = (label, name, value = "", full = true, rows = 4) =>
  `<label class="field ${full ? "full" : ""}">${e(label)}<textarea name="${e(name)}" rows="${rows}">${e(value)}</textarea></label>`;
const check = (label, name, checked) =>
  `<label class="checkbox-field full"><input name="${e(name)}" type="checkbox" ${checked ? "checked" : ""}> ${e(label)}</label>`;
const select = (label, name, value, options, full = false) =>
  `<label class="field ${full ? "full" : ""}">${e(label)}<select name="${e(name)}">${options
    .map((o) => {
      const [v, l] = Array.isArray(o) ? o : [o, o];
      return `<option value="${e(v)}" ${String(v) === String(value) ? "selected" : ""}>${e(l)}</option>`;
    })
    .join("")}</select></label>`;
const head = (title, desc, action = "") =>
  `<div class="panel-head"><div><h2>${e(title)}</h2><p>${e(desc)}</p></div>${action}</div>`;
const form = (id, title, desc, fields, label = "Save changes") =>
  `<form id="${id}" class="card"><h2>${e(title)}</h2><p>${e(desc)}</p><div class="field-grid">${fields}</div><div class="form-actions"><button class="button" type="submit">${e(label)}</button></div></form>`;
const table = (headers, rows, empty = "No records yet.") =>
  rows.length
    ? `<div class="table-card"><table><thead><tr>${headers.map((h) => "<th>" + e(h) + "</th>").join("")}</tr></thead><tbody>${rows.map((row) => "<tr>" + row.map((c) => "<td>" + c + "</td>").join("") + "</tr>").join("")}</tbody></table></div>`
    : `<div class="card empty-state">${e(empty)}</div>`;
const state = { data: null, csrf: "", panel: "overview", sections: [] };
async function api(path, method = "GET", input) {
  const r = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrf },
    body: input === undefined ? undefined : JSON.stringify(input),
  });
  if (r.status === 401) {
    location.replace("/admin/");
    throw new Error("Please sign in.");
  }
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function alert(message, isError = false) {
  const el = $("#alert");
  el.className = isError ? "error" : "success";
  el.textContent = message;
  clearTimeout(alert.timer);
  alert.timer = setTimeout(() => (el.textContent = ""), 6500);
}
function getData(form) {
  const values = Object.fromEntries(new FormData(form));
  for (const input of form.querySelectorAll("input[type=checkbox]"))
    values[input.name] = input.checked;
  return values;
}
async function refresh() {
  state.data = await api("/api/admin/state");
  state.sections = [...state.data.sections].sort((a, b) => a.order - b.order);
  $("#mode-badge").textContent = state.data.settings.demoMode
    ? "Portfolio mode"
    : "Live configuration";
  render();
}
const imagePath = (v) => (v?.startsWith("/") ? v : "/assets/photos/" + v);
function imageOptions(optional = false) {
  const all = [...state.data.stock, ...state.data.media];
  return [
    ...(optional ? [["", "Not set"]] : []),
    ["/assets/logo.svg", "Original logo"],
    ...all.map((m) => [m.url, m.name]),
  ];
}
const navigation = {
  overview: "Overview",
  properties: "Properties",
  bookings: "Viewing requests",
  reservations: "Reservations",
  enquiries: "Enquiries",
  pages: "Pages & SEO",
  content: "Homepage editor",
  media: "Media library",
  branding: "Brand & appearance",
  integrations: "Pixels & SMTP",
  pricing: "Pricing & booking",
  audit: "Activity & backup",
};
function setPanel(p) {
  if (!navigation[p]) return;
  state.panel = p;
  document
    .querySelectorAll("[data-panel]")
    .forEach((b) => b.classList.toggle("active", b.dataset.panel === p));
  $("#panel-title").textContent = navigation[p];
  $("#sidebar").classList.remove("open");
  $("#admin-menu").setAttribute("aria-expanded", "false");
  render();
  window.scrollTo(0, 0);
}
function render() {
  if (!state.data) return;
  const d = state.data,
    s = d.settings;
  let html = "";
  switch (state.panel) {
    case "overview":
      html =
        head(
          "Your website at a glance",
          "Manage the complete property discovery and customer journey.",
        ) +
        `<div class="cards"><article class="stat"><span>Published properties</span><strong>${d.properties.filter((p) => p.status === "published").length}</strong></article><article class="stat"><span>Pending viewings</span><strong>${d.bookings.filter((x) => x.status === "pending").length}</strong></article><article class="stat"><span>Reservations</span><strong>${d.reservations.length}</strong></article><article class="stat"><span>New enquiries</span><strong>${d.enquiries.filter((x) => x.status === "new").length}</strong></article></div><div class="forms"><div class="card"><h2>Website content</h2><p>Update pages, listings, design and SEO from one place.</p><div class="form-actions"><button class="button" data-panel="properties">Manage properties</button><button class="button secondary" data-panel="content">Edit homepage</button></div></div><div class="card"><h2>Launch checklist</h2><p>Mode: <strong>${s.demoMode ? "Portfolio demonstration" : "Production configuration"}</strong></p><p>SMTP: ${s.smtp.enabled ? "Enabled" : "Not enabled"}</p><p>Stripe credentials: ${d.configured.stripe ? "Present" : "Not configured"}</p><p>Tracking: ${s.analytics.enabled ? "Configured" : "Disabled"}</p><button class="button secondary" data-panel="integrations">Manage integrations</button></div></div>` +
        head(
          "Recent activity",
          "Updates to the content and booking workflow.",
        ) +
        table(
          ["Activity", "Details", "Date"],
          d.audit
            .slice(0, 8)
            .map((x) => [e(x.action), e(x.detail), e(date(x.at))]),
          "Your changes will appear here.",
        );
      break;
    case "properties":
      html =
        head(
          "Property catalogue",
          "Create, edit, publish, archive or remove listings.",
          button("+ Add property", "new-property", "", ""),
        ) +
        `<div class="card"><input id="property-admin-search" class="filter-input" placeholder="Search property name, area or type"></div><div id="property-admin-table">${propertiesTable(d.properties)}</div>`;
      break;
    case "bookings":
      html =
        head(
          "Viewing requests",
          "Manage available appointment slots, confirmations and completed viewings.",
        ) +
        table(
          [
            "Property / reference",
            "Customer",
            "Date and time",
            "Status",
            "Update",
          ],
          d.bookings
            .slice()
            .reverse()
            .map((x) => [
              `<strong>${e(x.propertyName)}</strong><br><small>${e(x.id.slice(0, 8))}</small>`,
              `${e(x.name)}<br>${e(x.email)}<br>${e(x.phone || "")}`,
              e(x.date + " · " + x.time + " (Dubai)"),
              badge(x.status),
              statusForm(
                "bookings",
                x.id,
                x.status,
                bookingTransitions(x.status),
              ),
            ]),
          "No viewing requests yet.",
        );
      break;
    case "reservations":
      html =
        head(
          "Reservations and checkout",
          "Review request totals, payment status and reservation lifecycle.",
        ) +
        table(
          [
            "Property / reference",
            "Customer",
            "Deposit checkout",
            "Payment",
            "Status",
            "Update",
          ],
          d.reservations
            .slice()
            .reverse()
            .map((x) => [
              `<strong>${e(x.propertyName)}</strong><br><small>${e(x.id.slice(0, 8))}</small>`,
              `${e(x.name)}<br>${e(x.email)}`,
              money(x.quote?.total),
              badge(x.paymentStatus),
              badge(x.status),
              statusForm(
                "reservations",
                x.id,
                x.status,
                reservationTransitions(x.status, x.paymentStatus),
              ),
            ]),
          "No reservation requests yet.",
        );
      break;
    case "enquiries":
      html =
        head(
          "Customer enquiries",
          "Track incoming contact and property enquiries.",
        ) +
        table(
          ["Name", "Contact", "Property", "Message", "Status", "Update"],
          d.enquiries
            .slice()
            .reverse()
            .map((x) => [
              e(x.name),
              e(x.email),
              e(x.propertyName),
              e(x.message),
              badge(x.status),
              statusForm("enquiries", x.id, x.status, [
                "new",
                "contacted",
                "closed",
              ]),
            ]),
          "No contact enquiries yet.",
        );
      break;
    case "pages":
      html =
        head(
          "Pages and SEO",
          "Manage site pages, publish status, search metadata, sharing images and indexing.",
          button("+ Add page", "new-page", "", ""),
        ) +
        table(
          ["Page", "URL", "SEO title", "Indexing", "Status", "Actions"],
          d.pages.map((p) => [
            e(p.title),
            `<a href="${e(p.path)}" target="_blank" rel="noopener">${e(p.path)}</a>`,
            e(p.seoTitle),
            p.indexable ? "Allowed" : "Noindex",
            badge(p.status),
            `<div class="table-actions">${button("Edit", "edit-page", p.id)}${p.core ? "" : button("Delete", "delete-page", p.id, "danger")}</div>`,
          ]),
        );
      break;
    case "content":
      html =
        head(
          "Homepage content editor",
          "Edit copy, images and section order. Saving publishes changes on the Node-hosted website.",
        ) +
        `<div class="notice">Empty overrides restore the original content. Use the page editor for SEO and extra pages.</div><form id="content-form"><div id="section-editor-list">${renderContentSections()}</div><div class="form-actions"><button class="button" type="submit">Save homepage changes</button></div></form>`;
      break;
    case "media":
      html =
        head(
          "Media library",
          "Upload JPG, PNG or WebP images, up to 5 MB each.",
        ) +
        `<form class="card" id="media-form"><label class="field">Choose an image<input type="file" id="media-upload" accept="image/jpeg,image/png,image/webp" required></label><div class="form-actions"><button class="button" type="submit">Upload image</button></div></form><div class="media-grid">${[...d.media, ...d.stock].map((m) => `<article class="media-card"><img src="${e(m.url)}" alt=""><div class="media-info"><strong>${e(m.name)}</strong><small>${e(m.url)}</small>${m.bundled ? "<small>Bundled image</small>" : button("Delete", "delete-media", m.id, "danger")}</div></article>`).join("")}</div>`;
      break;
    case "branding":
      html =
        head(
          "Brand & appearance",
          "Manage identity, theme colours, contact information and website indexing.",
        ) +
        `<div class="card"><div class="preview-logo" style="background:${e(s.colors.primary)}"><img src="${e(s.logo)}" alt=""><span>${e(s.brandName)} ${e(s.brandSub)}</span></div></div>` +
        form(
          "brand-form",
          "Brand settings",
          "These settings update the public website dynamically.",
          field("Brand name", "brandName", s.brandName) +
            field("Brand subtitle", "brandSub", s.brandSub) +
            select("Logo", "logo", s.logo, imageOptions()) +
            select("Favicon", "favicon", s.favicon, imageOptions()) +
            field("Primary colour", "primary", s.colors.primary, "color") +
            field("Accent colour", "accent", s.colors.accent, "color") +
            field(
              "Background colour",
              "background",
              s.colors.background,
              "color",
            ) +
            field("Text colour", "text", s.colors.text, "color") +
            field(
              "Website origin / domain",
              "siteUrl",
              s.siteUrl,
              "url",
              "placeholder='https://example.com'",
              true,
            ) +
            field("Contact email", "contactEmail", s.contactEmail, "email") +
            field("Contact phone", "contactPhone", s.contactPhone, "tel") +
            check("Block indexing for entire website", "noindex", s.noindex) +
            check(
              "Portfolio / demonstration mode (no live payments or email notifications)",
              "demoMode",
              s.demoMode,
            ),
        );
      break;
    case "integrations":
      html =
        head(
          "Tracking & SMTP",
          "Manage consent-based analytics and verified outgoing mail configuration.",
        ) +
        form(
          "tracking-form",
          "Analytics and pixels",
          "Only GA4 and Meta Pixel IDs are accepted. Tracking runs only after visitor consent.",
          field(
            "Google Analytics 4 ID",
            "gaId",
            s.analytics.gaId,
            "text",
            "placeholder='G-XXXXXXXX'",
          ) +
            field(
              "Meta Pixel ID",
              "pixelId",
              s.analytics.pixelId,
              "text",
              "placeholder='123456789012345'",
            ) +
            check(
              "Enable configured analytics after consent",
              "enabled",
              s.analytics.enabled,
            ),
        ) +
        form(
          "smtp-form",
          "SMTP connection",
          "Passwords are encrypted locally; credentials are not exposed to the website or included in exports. The test button sends only to the configured notification address.",
          field(
            "SMTP hostname",
            "host",
            s.smtp.host,
            "text",
            "placeholder='smtp.example.com'",
          ) +
            field(
              "SMTP port",
              "port",
              s.smtp.port,
              "number",
              "min=1 max=65535",
            ) +
            field("SMTP username", "user", s.smtp.user) +
            field(
              "SMTP password" + (s.smtp.passwordSet ? " (saved)" : ""),
              "password",
              "",
              "password",
              "autocomplete='new-password' placeholder='Leave empty to keep existing'",
            ) +
            field("From email", "from", s.smtp.from, "email") +
            field("Notification email", "notify", s.smtp.notify, "email") +
            check(
              "Use implicit TLS (typically port 465)",
              "secure",
              s.smtp.secure,
            ) +
            check(
              "Send notifications for live customer requests",
              "enabled",
              s.smtp.enabled,
            ) +
            check("Clear saved SMTP password", "clearPassword", false),
        ) +
        `<div class="card"><h2>Test SMTP connection</h2><p>Save your settings first. A connection test and one test email will be sent to the notification address.</p><button class="button secondary" data-action="test-smtp">Verify & send test email</button></div>`;
      break;
    case "pricing":
      html =
        head(
          "Pricing, booking & payment",
          "Configure reservation deposit, service fees, available viewing slots and Stripe checkout.",
        ) +
        form(
          "pricing-form",
          "Reservation pricing",
          "Amounts are calculated by the server. Reservation deposits are not the full property purchase price.",
          field(
            "Default deposit %",
            "depositPercent",
            s.pricing.depositPercent,
            "number",
            "min=.01 max=100 step=.01",
          ) +
            field(
              "Fixed service fee (AED)",
              "serviceFee",
              s.pricing.serviceFee,
              "number",
              "min=0 step=.01",
            ) +
            field(
              "Viewing booking days ahead",
              "daysAhead",
              s.booking.daysAhead,
              "number",
              "min=1 max=365",
            ) +
            field(
              "Available times (Dubai UTC+4, comma-separated)",
              "slots",
              s.booking.slots.join(", "),
              "text",
              "",
              true,
            ),
        ) +
        form(
          "payment-form",
          "Stripe Checkout",
          "No card details are stored. The server requires STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and APP_BASE_URL. Live charges additionally require explicit PAYMENTS_LIVE=true and production mode.",
          check(
            "Enable Stripe hosted checkout when configured",
            "enabled",
            s.payment.enabled,
          ),
        ) +
        `<div class="notice">Gateway credentials: ${d.configured.stripe ? "Configured on the server" : "Not yet configured"}. ${s.demoMode ? "Portfolio mode blocks live payment and email notifications." : "Production configuration active; verify real listing data and payment credentials first."}</div>`;
      break;
    case "audit":
      html =
        head(
          "Activity and backup",
          "Review recent administrative changes and export an authenticated site backup.",
        ) +
        `<div class="card"><h2>Export site backup</h2><p>Contains the site settings, listings, pages and customer records. Keep the export private. SMTP secrets are excluded.</p><a class="button" href="/api/admin/backup" download>Download JSON backup</a></div>` +
        table(
          ["Action", "Details", "Date"],
          d.audit.map((x) => [e(x.action), e(x.detail), e(date(x.at))]),
          "No activity recorded.",
        );
      break;
  }
  $("#panel").innerHTML = html;
}
function propertiesTable(list) {
  return table(
    ["Image", "Property", "Type / area", "Price", "Status", "Actions"],
    list.map((p) => [
      `<img class="thumb" src="${e(imagePath(p.image))}" alt="">`,
      `<strong>${e(p.name)}</strong><br><small>${e(p.slug)}</small>`,
      e(p.type + " · " + p.area),
      money(p.price) + (p.purpose === "Rent" ? " / year" : ""),
      badge(p.status),
      `<div class="table-actions">${button("Edit", "edit-property", p.id)}${p.status === "published" ? `<a class="tiny-button secondary" href="/properties/${e(p.slug)}/" target="_blank" rel="noopener">View</a>` : ""}${button("Delete", "delete-property", p.id, "danger")}</div>`,
    ]),
    "No matching properties.",
  );
}
function bookingTransitions(status) {
  return (
    {
      pending: ["pending", "confirmed", "cancelled", "declined"],
      confirmed: ["confirmed", "completed", "cancelled"],
      completed: ["completed"],
      cancelled: ["cancelled"],
      declined: ["declined"],
    }[status] || [status]
  );
}
function reservationTransitions(status, payment) {
  const result = {
    pending: ["pending", "confirmed", "cancelled", "expired"],
    confirmed: ["confirmed", "completed", "cancelled", "expired"],
    paid: ["paid", "confirmed", "completed"],
    payment_review: ["payment_review", "confirmed", "completed"],
    completed: ["completed"],
    cancelled: ["cancelled"],
    expired: ["expired"],
  }[status] || [status];
  return payment === "paid"
    ? result.filter((s) => !["cancelled", "expired"].includes(s))
    : result;
}
function statusForm(kind, id, status, options) {
  return `<form class="status-form" data-kind="${kind}" data-id="${e(id)}"><select name="status" aria-label="Change status">${options.map((v) => `<option ${v === status ? "selected" : ""}>${e(v)}</option>`).join("")}</select> <button class="tiny-button" type="submit">Save</button></form>`;
}
function editProperty(id) {
  const p = id
    ? state.data.properties.find((p) => p.id === id)
    : {
        name: "",
        slug: "",
        type: "Villa",
        area: "",
        purpose: "Buy",
        price: "",
        beds: 3,
        baths: 3,
        size: "",
        deposit: "",
        features: [],
        image: "/assets/photos/hero.jpg",
        alt: "",
        tag: "",
        description: "",
        status: "draft",
        seoTitle: "",
        seoDescription: "",
      };
  if (!p) return;
  $("#editor-content").innerHTML =
    `<form id="property-form" class="editor-form" data-id="${e(id || "")}"><h2>${id ? "Edit property" : "Create property"}</h2><p>Set property details, pricing, images and SEO.</p><div class="field-grid">${field("Property name", "name", p.name, "text", "required")}${field("URL slug", "slug", p.slug)}${field("Property type", "type", p.type, "text", "required")}${field("Community / location", "area", p.area, "text", "required")}${select("Transaction", "purpose", p.purpose, ["Buy", "Rent"])}${field("Price / annual rent (AED)", "price", p.price, "number", "required min=1 step=.01")}${field("Bedrooms", "beds", p.beds, "number", "required min=0")}${field("Bathrooms", "baths", p.baths, "number", "required min=0")}${field("Floor area (sq ft)", "size", p.size, "number", "required min=1")}${field("Custom reservation deposit (AED, optional)", "deposit", p.deposit ?? "", "number", "min=1 step=.01")}${select("Property image", "image", imagePath(p.image), imageOptions(), true)}${field("Image alt text", "alt", p.alt, "text", "", true)}${field("Collection label", "tag", p.tag)}${select("Publish status", "status", p.status, ["draft", "published", "archived"])}${area("Property description", "description", p.description)}${area("Features (one per line)", "features", p.features.join("\n"))}${field("SEO title", "seoTitle", p.seoTitle, "text", "", true)}${area("SEO meta description", "seoDescription", p.seoDescription, true, 2)}</div><div class="form-actions"><button type="submit" class="button">Save property</button></div></form>`;
  $("#editor-dialog").showModal();
}
function editPage(id) {
  const p = id
    ? state.data.pages.find((p) => p.id === id)
    : {
        title: "",
        slug: "",
        seoTitle: "",
        seoDescription: "",
        keywords: "",
        ogImage: "",
        status: "draft",
        indexable: false,
        showInNav: false,
        body: "",
      };
  if (!p) return;
  $("#editor-content").innerHTML =
    `<form id="page-form" class="editor-form" data-id="${e(id || "")}"><h2>${id ? "Edit page" : "Create page"}</h2><p>Set page text, SEO and publication settings.</p><div class="field-grid">${field("Page title", "title", p.title, "text", "required")}${field("URL slug", "slug", p.slug, "text", p.core ? "readonly" : "")}${field("SEO page title", "seoTitle", p.seoTitle, "text", "", true)}${area("Meta description", "seoDescription", p.seoDescription, true, 3)}${field("Meta keywords (optional)", "keywords", p.keywords, "text", "", true)}${select("Social share image", "ogImage", p.ogImage, imageOptions(true), true)}${p.core ? "" : select("Status", "status", p.status, ["draft", "published"])}${check("Allow indexing when site-wide indexing is enabled", "indexable", p.indexable)}${p.core ? "" : check("Display this page in the website menu", "showInNav", p.showInNav)}${area(p.core ? "Additional page content" : "Page content (plain text, paragraph breaks supported)", "body", p.body, true, 8)}</div><div class="form-actions"><button type="submit" class="button">Save page</button></div></form>`;
  $("#editor-dialog").showModal();
}
function renderContentSections() {
  return state.sections
    .map((section, index) => {
      const conf = state.data.schema.find((x) => x.key === section.key);
      if (!conf) return "";
      return `<details class="section-editor" data-section="${e(section.key)}"><summary>${e(conf.label)} <span class="badge">${section.visible ? "Visible" : "Hidden"}</span></summary><div class="section-settings"><label class="checkbox-field"><input type="checkbox" data-section-visible="${e(section.key)}" ${section.visible ? "checked" : ""}> Display section</label><div>${button("Move up", "section-up", section.key)}${button("Move down", "section-down", section.key)}</div></div><div class="field-grid">${conf.fields
        .map((f) => {
          const v = state.data.content[f.id] ?? f.value;
          return f.kind === "image"
            ? select(f.label, f.id, v, imageOptions(), true)
            : area(
                f.label,
                f.id,
                v,
                true,
                Math.min(5, Math.max(2, Math.ceil(v.length / 95))),
              );
        })
        .join("")}</div></details>`;
    })
    .join("");
}
function rememberContentInputs() {
  const form = $("#content-form");
  if (!form) return;
  for (const el of form.querySelectorAll("[name]"))
    state.data.content[el.name] = el.value;
  for (const el of form.querySelectorAll("[data-section-visible]")) {
    const row = state.sections.find((s) => s.key === el.dataset.sectionVisible);
    if (row) row.visible = el.checked;
  }
}
async function saveSettings(input) {
  await api("/api/admin/settings", "PUT", input);
  await refresh();
  alert("Settings saved.");
}
document.addEventListener("click", async (event) => {
  const b = event.target.closest("button");
  if (!b) return;
  if (b.dataset.panel) {
    setPanel(b.dataset.panel);
    return;
  }
  const action = b.dataset.action,
    id = b.dataset.id;
  if (!action) return;
  try {
    if (action === "new-property" || action === "edit-property")
      editProperty(id);
    if (action === "new-page" || action === "edit-page") editPage(id);
    if (
      action === "delete-property" &&
      confirm("Delete this property? You can archive it instead.")
    ) {
      await api("/api/admin/properties/" + encodeURIComponent(id), "DELETE");
      await refresh();
      alert("Property deleted.");
    }
    if (action === "delete-page" && confirm("Delete this page?")) {
      await api("/api/admin/pages/" + id, "DELETE");
      await refresh();
      alert("Page deleted.");
    }
    if (
      action === "delete-media" &&
      confirm("Delete this image? Images in use cannot be deleted.")
    ) {
      await api("/api/admin/media/" + id, "DELETE");
      await refresh();
      alert("Image deleted.");
    }
    if (action === "test-smtp") {
      b.disabled = true;
      const r = await api("/api/admin/smtp/test", "POST", {});
      alert(r.message);
    }
    if (action.startsWith("section-")) {
      rememberContentInputs();
      const i = state.sections.findIndex((s) => s.key === id),
        direction = action === "section-up" ? -1 : 1,
        j = i + direction;
      if (j >= 0 && j < state.sections.length) {
        [state.sections[i], state.sections[j]] = [
          state.sections[j],
          state.sections[i],
        ];
        state.sections.forEach((s, i) => (s.order = i));
        $("#section-editor-list").innerHTML = renderContentSections();
      }
    }
  } catch (err) {
    alert(err.message, true);
  } finally {
    b.disabled = false;
  }
});
document.addEventListener("input", (event) => {
  if (event.target.id === "property-admin-search") {
    const q = event.target.value.toLowerCase().trim();
    $("#property-admin-table").innerHTML = propertiesTable(
      state.data.properties.filter((p) =>
        [p.name, p.type, p.area].join(" ").toLowerCase().includes(q),
      ),
    );
  }
});
document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!form.id && !form.classList.contains("status-form")) return;
  event.preventDefault();
  const submit = form.querySelector("[type=submit]");
  if (submit) submit.disabled = true;
  try {
    const v = getData(form);
    if (form.id === "property-form") {
      const id = form.dataset.id;
      await api(
        "/api/admin/properties" + (id ? "/" + id : ""),
        id ? "PUT" : "POST",
        v,
      );
      $("#editor-dialog").close();
      await refresh();
      alert("Property saved.");
    } else if (form.id === "page-form") {
      const id = form.dataset.id;
      await api(
        "/api/admin/pages" + (id ? "/" + id : ""),
        id ? "PUT" : "POST",
        v,
      );
      $("#editor-dialog").close();
      await refresh();
      alert("Page saved.");
    } else if (form.id === "content-form") {
      const values = {};
      for (const sec of state.data.schema)
        for (const f of sec.fields) {
          const value = v[f.id] ?? "";
          values[f.id] = value === f.value ? null : value;
        }
      const sections = state.sections.map((s) => ({
        ...s,
        visible: form.querySelector('[data-section-visible="' + s.key + '"]')
          .checked,
      }));
      await api("/api/admin/content", "PUT", { values, sections });
      await refresh();
      alert("Homepage saved.");
    } else if (form.id === "media-form") {
      const file = $("#media-upload").files[0];
      if (!file || file.size > 5 * 1024 * 1024)
        throw new Error("Select a JPG, PNG or WebP under 5 MB.");
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await api("/api/admin/media", "POST", { name: file.name, data: base64 });
      await refresh();
      alert("Image uploaded.");
    } else if (form.id === "brand-form")
      await saveSettings({
        brandName: v.brandName,
        brandSub: v.brandSub,
        logo: v.logo,
        favicon: v.favicon,
        colors: {
          primary: v.primary,
          accent: v.accent,
          background: v.background,
          text: v.text,
        },
        siteUrl: v.siteUrl,
        contactEmail: v.contactEmail,
        contactPhone: v.contactPhone,
        noindex: v.noindex,
        demoMode: v.demoMode,
      });
    else if (form.id === "tracking-form") await saveSettings({ analytics: v });
    else if (form.id === "smtp-form") await saveSettings({ smtp: v });
    else if (form.id === "pricing-form")
      await saveSettings({
        pricing: { depositPercent: v.depositPercent, serviceFee: v.serviceFee },
        booking: { daysAhead: v.daysAhead, slots: v.slots },
      });
    else if (form.id === "payment-form") await saveSettings({ payment: v });
    else if (form.classList.contains("status-form")) {
      await api(
        "/api/admin/" + form.dataset.kind + "/" + form.dataset.id,
        "PUT",
        { status: v.status },
      );
      await refresh();
      alert("Status updated.");
    }
  } catch (err) {
    alert(err.message, true);
  } finally {
    if (submit) submit.disabled = false;
  }
});
$("#dialog-close").addEventListener("click", () => $("#editor-dialog").close());
$("#admin-menu").addEventListener("click", () => {
  const open = $("#sidebar").classList.toggle("open");
  $("#admin-menu").setAttribute("aria-expanded", String(open));
});
$("#logout").addEventListener("click", async () => {
  try {
    await api("/api/admin/logout", "POST", {});
  } finally {
    location.replace("/admin/");
  }
});
(async () => {
  try {
    const session = await api("/api/admin/session");
    state.csrf = session.csrf;
    await refresh();
  } catch (err) {
    alert(err.message, true);
  }
})();
