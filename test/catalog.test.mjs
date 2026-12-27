import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { filterProperties, validEnquiry } from "../public/catalog.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "../server.mjs";
const properties = JSON.parse(
  await readFile(new URL("../public/data/properties.json", import.meta.url)),
);
test("search filters, price sort and saved property selection work", () => {
  assert.equal(properties.length, 8);
  assert.equal(
    filterProperties(properties, { purpose: "Rent", area: "Dubai Marina" })
      .length,
    1,
  );
  assert.equal(
    filterProperties(properties, {
      purpose: "Buy",
      type: "Villa",
      budget: 8000000,
    }).length,
    2,
  );
  assert.equal(
    filterProperties(
      properties,
      { savedOnly: true },
      new Set(["noor-pavilion"]),
    ).length,
    1,
  );
  assert.equal(
    filterProperties(properties, { sort: "low" })[0].id,
    "azure-apartment",
  );
});
test("advanced keyword and bedroom filters combine with existing criteria", () => {
  assert.equal(
    filterProperties(properties, { keyword: "Dubai Marina", beds: 3 }).length,
    1,
  );
  assert.equal(
    filterProperties(properties, { type: "Villa", beds: 5, purpose: "Buy" })
      .length,
    3,
  );
  assert.equal(
    filterProperties(properties, { keyword: "Infinity pool" }).length,
    2,
  );
});
test("demo enquiry validates consent, contact and property", () => {
  const valid = {
    name: "Demo User",
    email: "demo@example.com",
    property: "horizon-loft",
    message: "Demo",
    consent: true,
  };
  assert.equal(validEnquiry(valid, properties), true);
  assert.equal(validEnquiry({ ...valid, consent: false }, properties), false);
  assert.equal(
    validEnquiry({ ...valid, property: "unknown" }, properties),
    false,
  );
});
test("Node server provides source, photos, catalog and demo API", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arq-catalog-"));
  const server = await createServer({ dataDir: dir, env: {} });
  t.after(() => rm(dir, { recursive: true, force: true }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  const html = await (await fetch(base)).text();
  assert.ok(html.includes("ARQVELLA"));
  assert.ok((html.match(/<section\b/g) || []).length >= 13);
  assert.equal(
    (await fetch(base + "/assets/photos/hero.jpg")).headers.get("content-type"),
    "image/jpeg",
  );
  assert.equal((await fetch(base + "/catalog.mjs")).status, 200);
  assert.equal(
    (await (await fetch(base + "/api/properties?purpose=Rent")).json())
      .properties.length,
    3,
  );
  assert.equal(
    (
      await fetch(base + "/api/enquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Demo User",
          email: "demo@example.com",
          property: "",
          message: "",
          consent: true,
        }),
      })
    ).status,
    200,
  );
});
