import { cp, mkdir, rm, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createInitial, renderPublic } from "../lib/cms.mjs";
await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });
const template = await readFile("public/index.html", "utf8"),
  properties = JSON.parse(
    await readFile("public/data/properties.json", "utf8"),
  );
const db = createInitial(properties, template);
const pages = [
  ...db.pages.map((p) => p.path),
  ...db.properties.map((p) => "/properties/" + p.slug + "/"),
];
for (const path of pages) {
  const html = renderPublic(template, db, path);
  if (!html) throw Error("Failed to generate " + path);
  const dir = resolve("dist", "." + path);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "index.html"), html);
}
console.log(
  "Static public portfolio created in dist/; administration and runtime data excluded.",
);
