import { filterProperties, formatPrice, validEnquiry } from "./catalog.mjs";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
document.documentElement.classList.add("js");

const icons = {
  heart:
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20.2 8.1c0 4.7-8.2 9.8-8.2 9.8S3.8 12.8 3.8 8.1a4.5 4.5 0 0 1 8.2-2.6 4.5 4.5 0 0 1 8.2 2.6Z" stroke="currentColor" stroke-width="1.6"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 21s6-6.2 6-12a6 6 0 1 0-12 0c0 5.8 6 12 6 12Z" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="9" r="2" stroke="currentColor" stroke-width="1.6"/></svg>',
  bed: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 20v-8c0-1.6 1.3-3 3-3h12c1.7 0 3 1.4 3 3v8M3 16h18M5 9V5h14v4M9 9V7h6v2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  bath: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 12h18v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5v-3ZM6 12V6a3 3 0 0 1 6 0v1M10 7h4M6 20v2M18 20v2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  size: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="1" stroke="currentColor" stroke-width="1.5"/><path d="M7 14v3h3M17 10V7h-3M7 17 17 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
};
const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const photo = (file) =>
  file.startsWith("/") ? file : `/assets/photos/${encodeURIComponent(file)}`;

const state = {
  properties: [],
  saved: new Set(),
  compare: new Set(),
  savedOnly: false,
  selectedProperty: null,
  activeSlide: 0,
};
try {
  const saved = JSON.parse(localStorage.getItem("arqvella.saved") || "[]");
  if (Array.isArray(saved))
    state.saved = new Set(saved.filter((id) => typeof id === "string"));
} catch {
  /* localStorage can be unavailable in a restricted preview. */
}

const observer =
  "IntersectionObserver" in window && !reducedMotion
    ? new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("visible");
              observer.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.08 },
      )
    : null;
function observeReveal() {
  $$(".reveal:not(.visible)").forEach((el) =>
    observer ? observer.observe(el) : el.classList.add("visible"),
  );
}
observeReveal();

const menu = $("#navigation");
const menuToggle = $(".menu-toggle");
function closeMenu() {
  menu.classList.remove("open");
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.setAttribute("aria-label", "Open navigation");
}
menuToggle.addEventListener("click", () => {
  if (menu.classList.contains("open")) return closeMenu();
  menu.classList.add("open");
  menuToggle.setAttribute("aria-expanded", "true");
  menuToggle.setAttribute("aria-label", "Close navigation");
});
menu
  .querySelectorAll("a")
  .forEach((link) => link.addEventListener("click", closeMenu));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeMenu();
});
$("#year").textContent = new Date().getFullYear();

let scrollPending = false;
function drawScroll() {
  const maximum = document.documentElement.scrollHeight - innerHeight;
  $("#scroll-progress").style.width =
    maximum > 0 ? `${(100 * scrollY) / maximum}%` : "0";
  $(".header").classList.toggle(
    "scrolled",
    scrollY > 55 || document.body.classList.contains("inner-page"),
  );
  if (!reducedMotion && scrollY < innerHeight)
    $(".hero-image").style.setProperty(
      "--parallax",
      `${Math.min(scrollY * 0.12, 65)}px`,
    );
  scrollPending = false;
}
addEventListener(
  "scroll",
  () => {
    if (!scrollPending) {
      scrollPending = true;
      requestAnimationFrame(drawScroll);
    }
  },
  { passive: true },
);
drawScroll();

const slides = [
  {
    file: "hero.jpg",
    alt: "Stone villa and courtyard pool at sunset",
    label: "THE SIGNATURE COLLECTION",
  },
  {
    file: "terrace.jpg",
    alt: "Modern illuminated villa with an infinity pool at twilight",
    label: "THE WATERFRONT COLLECTION",
  },
  {
    file: "interior.jpg",
    alt: "Bright contemporary apartment interior",
    label: "THE CITY COLLECTION",
  },
];
slides.slice(1).forEach((slide) => {
  const img = new Image();
  img.src = photo(slide.file);
});
let slideTimeout;
$$(".hero-pager button").forEach((button) =>
  button.addEventListener("click", () => {
    const index = Number(button.dataset.slide);
    if (index === state.activeSlide) return;
    const target = slides[index];
    const image = $(".hero-image img");
    clearTimeout(slideTimeout);
    state.activeSlide = index;
    image.classList.add("fading");
    const update = () => {
      image.src = photo(target.file);
      image.alt = target.alt;
      $(".caption-index").textContent = `0${index + 1} / 03`;
      $(".hero-caption > span:last-child").innerHTML =
        `${target.label}<br><small>Architecture · Design · Lifestyle</small>`;
      $$(".hero-pager button").forEach((element, i) => {
        element.classList.toggle("active", i === index);
        element.setAttribute("aria-pressed", String(i === index));
      });
      image.classList.remove("fading");
    };
    if (reducedMotion) update();
    else slideTimeout = setTimeout(update, 180);
  }),
);

function updateSavedCount() {
  $("#saved-count").textContent = state.saved.size;
  $("#nav-saved").setAttribute(
    "aria-label",
    `View saved properties (${state.saved.size})`,
  );
}
let toastTimer;
function toast(message) {
  const box = $("#toast");
  box.textContent = message;
  box.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("visible"), 2400);
}
function toggleSaved(id) {
  const property = state.properties.find((item) => item.id === id);
  if (!property) return;
  if (state.saved.has(id)) {
    state.saved.delete(id);
    toast(`${property.name} removed from your shortlist`);
  } else {
    state.saved.add(id);
    toast(`${property.name} saved to your shortlist`);
  }
  try {
    localStorage.setItem("arqvella.saved", JSON.stringify([...state.saved]));
  } catch {}
  updateSavedCount();
  // Preserve focus and scroll when updating the current card.
  const button = document.querySelector(`.save-btn[data-save="${id}"]`);
  if (button) {
    button.classList.toggle("saved", state.saved.has(id));
    button.setAttribute("aria-pressed", String(state.saved.has(id)));
    button.setAttribute(
      "aria-label",
      `${state.saved.has(id) ? "Remove" : "Save"} ${property.name}`,
    );
  }
  const modalSave = $("#dialog-save");
  if (modalSave && state.selectedProperty === id)
    modalSave.textContent = state.saved.has(id)
      ? "Remove from shortlist"
      : "Save to shortlist";
  if (state.savedOnly) renderProperties();
}

const formatSpecs = (property) => `
  <span>${icons.bed}${property.beds} beds</span>
  <span>${icons.bath}${property.baths} baths</span>
  <span>${icons.size}${property.size.toLocaleString("en-US")} sq ft</span>`;

function getFilters() {
  return {
    purpose: $("#purpose").value,
    area: $("#area").value,
    type: $("#type").value,
    budget: $("#budget").value,
    sort: $("#sort").value,
    savedOnly: state.savedOnly,
    keyword: $("#keyword").value,
    beds: $("#beds").value,
  };
}
function syncTabs() {
  const purpose = $("#purpose").value;
  $$("[data-purpose]").forEach((button) => {
    const isSelected = !state.savedOnly && button.dataset.purpose === purpose;
    button.classList.toggle("selected", isSelected);
    button.setAttribute("aria-pressed", String(isSelected));
  });
  $("#saved-only").classList.toggle("selected", state.savedOnly);
  $("#saved-only").setAttribute("aria-pressed", String(state.savedOnly));
}
function card(property) {
  const isSaved = state.saved.has(property.id);
  const price = property.price.toLocaleString("en-AE");
  const comparing = state.compare.has(property.id);
  return `<article class="property-card">
    <div class="property-photo"><button class="property-image-link" type="button" data-view="${esc(property.id)}" aria-label="View ${esc(property.name)} details"><img src="${photo(property.image)}" alt="${esc(property.alt)}" width="1200" height="800" loading="lazy"></button>
    <span class="property-badge">For ${property.purpose === "Buy" ? "sale" : "rent"}</span>
    <button type="button" class="save-btn${isSaved ? " saved" : ""}" data-save="${esc(property.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? "Remove" : "Save"} ${esc(property.name)}">${icons.heart}</button></div>
    <div class="property-body">
      <div class="property-location">${icons.pin}${esc(property.area)} · ${esc(property.type)}</div>
      <h3 class="property-name"><button type="button" data-view="${esc(property.id)}">${esc(property.name)}</button></h3>
      <div class="property-specs">${formatSpecs(property)}</div>
      <div class="property-bottom"><strong class="property-price">AED ${price}${property.purpose === "Rent" ? "<small> / year</small>" : ""}</strong>
      <button type="button" class="link-btn" data-view="${esc(property.id)}">View details</button></div>
      <button class="compare-toggle${comparing ? " comparing" : ""}" type="button" data-compare="${esc(property.id)}" aria-pressed="${comparing}"><span class="compare-box">${comparing ? "✓" : "+"}</span><span>${comparing ? "Added to comparison" : "Add to compare"}</span></button>
    </div></article>`;
}
function renderProperties() {
  const results = filterProperties(state.properties, getFilters(), state.saved);
  $("#results-count").textContent =
    `${results.length} ${results.length === 1 ? "property" : "properties"}${state.savedOnly ? " in your shortlist" : " shown"}`;
  $("#property-grid").innerHTML = results.length
    ? results.map(card).join("")
    : `<div class="empty"><h3>${state.savedOnly ? "Your shortlist is empty" : "No matching properties"}</h3><p>${state.savedOnly ? "Save homes using the heart button to keep them here." : "Try adjusting the filters or increasing your budget."}</p><button type="button" class="btn btn-dark" data-reset>Show all properties</button></div>`;
  syncTabs();
  updateActiveFilters();
  updateCompareTray();
}
function clearFilters() {
  $("#purpose").value = "All";
  $("#area").value = "";
  $("#type").value = "";
  $("#budget").value = "";
  $("#sort").value = "featured";
  $("#keyword").value = "";
  $("#beds").value = "";
  state.savedOnly = false;
}
function jumpToProperties() {
  $("#properties").scrollIntoView({
    behavior: reducedMotion ? "instant" : "smooth",
    block: "start",
  });
  closeMenu();
}
$("#property-search").addEventListener("submit", (event) => {
  event.preventDefault();
  state.savedOnly = false;
  $("#keyword").value = "";
  $("#beds").value = "";
  renderProperties();
  jumpToProperties();
});
$("#sort").addEventListener("change", renderProperties);
$("#keyword").addEventListener("input", renderProperties);
$("#beds").addEventListener("change", renderProperties);
$("#reset-filters").addEventListener("click", () => {
  clearFilters();
  renderProperties();
});
$("#saved-only").addEventListener("click", () => {
  clearFilters();
  state.savedOnly = true;
  renderProperties();
});
$$(".tabs [data-purpose]").forEach((button) =>
  button.addEventListener("click", () => {
    $("#purpose").value = button.dataset.purpose;
    state.savedOnly = false;
    renderProperties();
  }),
);
$$("[data-purpose-link]").forEach((button) =>
  button.addEventListener("click", () => {
    clearFilters();
    $("#purpose").value = button.dataset.purposeLink;
    renderProperties();
    jumpToProperties();
  }),
);
$$("[data-community]").forEach((button) =>
  button.addEventListener("click", () => {
    clearFilters();
    $("#area").value = button.dataset.community;
    renderProperties();
    jumpToProperties();
  }),
);
function showSaved() {
  clearFilters();
  state.savedOnly = true;
  renderProperties();
  jumpToProperties();
}
$("#nav-saved").addEventListener("click", showSaved);
$("#footer-saved").addEventListener("click", showSaved);

function updateActiveFilters() {
  const fields = ["purpose", "area", "type", "budget", "beds", "keyword"];
  const filters = fields.flatMap((id) => {
    const field = document.getElementById(id);
    if (!field.value || field.value === "All") return [];
    const label =
      field.tagName === "SELECT"
        ? field.selectedOptions[0].textContent
        : field.value;
    return [{ id, label }];
  });
  const target = $("#active-filters");
  target.hidden = filters.length === 0;
  target.innerHTML = filters
    .map(
      ({ id, label }) =>
        `<button type="button" class="filter-chip" data-clear-filter="${esc(id)}" aria-label="Remove ${esc(label)} filter">${esc(label)} <span aria-hidden="true">×</span></button>`,
    )
    .join("");
}

function compareItems() {
  return [...state.compare]
    .map((id) => state.properties.find((p) => p.id === id))
    .filter(Boolean);
}
function updateCompareTray() {
  const items = compareItems();
  $("#compare-count").textContent = items.length;
  $("#open-compare").disabled = items.length < 2;
  $("#compare-tray-open").disabled = items.length < 2;
  $("#compare-tray").hidden = items.length === 0;
  $("#compare-tray-count").textContent =
    `${items.length} of 3 selected · Select at least two.`;
  $("#compare-tray-items").innerHTML = items
    .map(
      (property) =>
        `<div class="compare-mini"><img src="${photo(property.image)}" alt=""><span>${esc(property.name)}</span><button type="button" data-remove-compare="${esc(property.id)}" aria-label="Remove ${esc(property.name)} from comparison">×</button></div>`,
    )
    .join("");
  $$("[data-compare]").forEach((button) => {
    const active = state.compare.has(button.dataset.compare);
    button.setAttribute("aria-pressed", String(active));
    button.classList.toggle("comparing", active);
    button.innerHTML = `<span class="compare-box">${active ? "✓" : "+"}</span><span>${active ? "Added to comparison" : "Add to compare"}</span>`;
  });
}
function toggleCompare(id) {
  if (!state.properties.some((p) => p.id === id)) return;
  if (state.compare.has(id)) state.compare.delete(id);
  else if (state.compare.size >= 3) {
    toast("Compare up to three properties at a time.");
    return;
  } else state.compare.add(id);
  updateCompareTray();
  if ($("#compare-dialog").open) {
    if (state.compare.size < 2) $("#compare-dialog").close();
    else renderCompare();
  }
}
function renderCompare() {
  const items = compareItems();
  const rows = [
    ["Price", (p) => formatPrice(p)],
    ["Transaction", (p) => (p.purpose === "Buy" ? "For sale" : "For rent")],
    ["Community", (p) => p.area],
    ["Property type", (p) => p.type],
    ["Bedrooms", (p) => p.beds],
    ["Bathrooms", (p) => p.baths],
    ["Floor area", (p) => p.size.toLocaleString("en-US") + " sq ft"],
    ["Highlights", (p) => p.features.join(" · ")],
  ];
  $("#comparison-grid").innerHTML =
    `<div class="comparison-scroll"><table class="comparison-table"><thead><tr><th scope="col">Property</th>${items.map((p) => `<th scope="col"><img src="${photo(p.image)}" alt=""><button class="compare-name" data-view="${esc(p.id)}" type="button">${esc(p.name)}</button><button class="link-btn" type="button" data-remove-compare="${esc(p.id)}">Remove</button></th>`).join("")}</tr></thead><tbody>${rows.map(([label, get]) => `<tr><th scope="row">${esc(label)}</th>${items.map((p) => `<td>${esc(get(p))}</td>`).join("")}</tr>`).join("")}<tr><th scope="row">Details</th>${items.map((p) => `<td><button type="button" class="btn btn-dark" data-view="${esc(p.id)}">View property</button></td>`).join("")}</tr></tbody></table></div>`;
}
function openCompare() {
  if (state.compare.size < 2) return;
  renderCompare();
  if (!$("#compare-dialog").open) $("#compare-dialog").showModal();
}
$("#open-compare").addEventListener("click", openCompare);
$("#compare-tray-open").addEventListener("click", openCompare);
$("#clear-compare").addEventListener("click", () => {
  state.compare.clear();
  updateCompareTray();
});

const propertyDialog = $("#property-dialog");
function openProperty(id) {
  const property = state.properties.find((item) => item.id === id);
  if (!property) return;
  state.selectedProperty = id;
  $("#property-dialog-content").innerHTML = `
    <img class="dialog-image" src="${photo(property.image)}" alt="${esc(property.alt)}">
    <div class="dialog-main">
      <div class="dialog-heading"><div><p class="eyebrow">${esc(property.tag)} · ${esc(property.area)}</p><h2 id="property-dialog-title">${esc(property.name)}</h2></div><strong class="property-price">${esc(formatPrice(property))}</strong></div>
      <div class="property-specs">${formatSpecs(property)}</div>
      <p>${esc(property.description)}</p>
      <h3>Residence highlights</h3><ul class="feature-list">${property.features.map((feature) => `<li>${esc(feature)}</li>`).join("")}</ul>
      <div class="dialog-actions"><button type="button" class="btn btn-dark" data-book-view="${esc(property.id)}">Schedule viewing</button><button type="button" class="btn btn-gold" data-reserve="${esc(property.id)}">Reservation checkout</button><button type="button" class="btn" id="dialog-save" data-save="${esc(property.id)}" style="border-color:#a38956;color:#344638">${state.saved.has(property.id) ? "Remove from shortlist" : "Save to shortlist"}</button></div>
      <button class="compare-toggle modal-compare" type="button" data-compare="${esc(property.id)}" aria-pressed="${state.compare.has(property.id)}"><span class="compare-box">${state.compare.has(property.id) ? "✓" : "+"}</span><span>${state.compare.has(property.id) ? "Added to comparison" : "Add to compare"}</span></button><p class="dialog-notice">Showcase listing; details and pricing are illustrative.</p><a class="link-btn" href="/properties/${esc(property.slug || property.id)}/">Open full property page</a>
    </div>`;
  if (!propertyDialog.open) propertyDialog.showModal();
}
document.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.save) toggleSaved(button.dataset.save);
  if (button.dataset.view) {
    if ($("#compare-dialog").open) $("#compare-dialog").close();
    openProperty(button.dataset.view);
  }
  if (button.dataset.compare) toggleCompare(button.dataset.compare);
  if (button.dataset.removeCompare) toggleCompare(button.dataset.removeCompare);
  if (button.dataset.clearFilter) {
    const field = document.getElementById(button.dataset.clearFilter);
    if (field) field.value = field.id === "purpose" ? "All" : "";
    renderProperties();
  }
  if (button.hasAttribute("data-reset")) {
    clearFilters();
    renderProperties();
  }
  if (button.dataset.enquire) {
    $("#enquiry-property").value = button.dataset.enquire;
    if (propertyDialog.open) propertyDialog.close();
    if ($("#compare-dialog").open) $("#compare-dialog").close();
    $("#contact").scrollIntoView({
      behavior: reducedMotion ? "instant" : "smooth",
    });
  }
  if (button.hasAttribute("data-close")) button.closest("dialog")?.close();
});
$$("dialog").forEach((dialog) =>
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  }),
);

const articles = {
  design: {
    title: "What makes a home feel exceptional?",
    paragraphs: [
      "A thoughtfully designed home begins with the essentials: natural light, room proportions, circulation and privacy. Consider how each room feels at different times of day and how it connects to the rest of the property.",
      "Texture and craftsmanship add depth. Materials such as timber and natural stone can create warmth, while careful detailing makes spaces feel resolved. Look beyond furniture staging to the quality of the underlying layout.",
      "Finally, think about your lifestyle. A beautiful home should also work for everyday routines, guests, storage and the time you spend together.",
    ],
  },
  location: {
    title: "Choosing the right neighbourhood",
    paragraphs: [
      "A neighbourhood shapes how you live. Consider distances to work, schools and essential services, along with noise, privacy, walkability and the surroundings that matter to you.",
      "Visit at different times if possible. A location can feel quite different on a weekday morning, in the evening or on a weekend.",
      "Make a shortlist of non-negotiables and compare properties against it rather than making a decision solely from photography.",
    ],
  },
  viewing: {
    title: "Questions to ask before a viewing",
    paragraphs: [
      "Before a viewing, clarify the property's size, layout, condition and what is included in the advertised price or rent. Ask for any relevant documents from the authorised seller or agent.",
      "During a viewing, inspect natural light, ventilation, storage, access, noise, fixtures and the surrounding neighbourhood. Take notes and compare them to your original priorities.",
      "Do not rely on illustrative pricing or unverified listing details. Confirm all particulars with an authorised property professional before making a real decision.",
    ],
  },
};
$$("[data-article]").forEach((button) =>
  button.addEventListener("click", () => {
    const article = articles[button.dataset.article];
    if (!article) return;
    $("#article-title").textContent = article.title;
    $("#article-body").replaceChildren(
      ...article.paragraphs.map((text) => {
        const p = document.createElement("p");
        p.textContent = text;
        return p;
      }),
    );
    $("#article-dialog").showModal();
  }),
);

$("#enquiry-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const input = Object.fromEntries(new FormData(form));
  input.consent = input.consent === "on";
  const output = $("#enquiry-status");
  if (!validEnquiry(input, state.properties)) {
    output.textContent = "Please check the details and try again.";
    return;
  }
  const config = window.arqConfig;
  if (config?.backend) {
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      const r = await fetch("/api/enquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      output.textContent = `Request received. Reference: ${data.reference}.${data.demo ? " Portfolio request; no live appointment is booked." : ""}`;
      form.reset();
      window.arqTrack?.("Lead", {});
    } catch (e) {
      output.textContent = e.message || "Request could not be submitted.";
    } finally {
      button.disabled = false;
    }
  } else
    output.textContent =
      "Thank you. Your viewing request has been validated for this showcase; no information was sent and no appointment was booked.";
});

try {
  const response = await fetch("/data/properties.json", { cache: "no-cache" });
  if (!response.ok) throw new Error("Catalog unavailable");
  state.properties = await response.json();
  for (const [id, key] of [
    ["area", "area"],
    ["type", "type"],
  ]) {
    const select = document.getElementById(id);
    const known = new Set([...select.options].map((o) => o.value));
    for (const value of [
      ...new Set(state.properties.map((p) => p[key])),
    ].sort()) {
      if (!known.has(value)) {
        const o = document.createElement("option");
        o.value = value;
        o.textContent = value;
        select.append(o);
      }
    }
  }
  state.saved = new Set(
    [...state.saved].filter((id) =>
      state.properties.some((property) => property.id === id),
    ),
  );
  state.properties.forEach((property) => {
    const option = document.createElement("option");
    option.value = property.id;
    option.textContent = property.name;
    $("#enquiry-property").append(option);
  });
  updateSavedCount();
  renderProperties();
} catch {
  $("#results-count").textContent = "Property collection unavailable.";
  $("#property-grid").innerHTML =
    '<div class="empty"><h3>Unable to load properties</h3><p>Please refresh the preview to try again.</p></div>';
}
