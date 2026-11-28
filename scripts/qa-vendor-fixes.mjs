// Runs actual UI in a network-isolated fixture. Never loads Vite config or .env.
import fs from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { chromium } from "playwright-core";

const root = process.cwd();
const out = path.join(root, "evidence/vendor-fixes-2026-11-28");
await fs.mkdir(out, { recursive: true });
await build({ entryPoints: ["tests/fixtures/vendor-fixes-ui.tsx"], bundle: true, platform: "browser", format: "esm", outdir: out,
  splitting: true, define: { "process.env.NODE_ENV": '"development"' }, tsconfig: "tsconfig.json" });
const compiler = await compile(await fs.readFile("app/styles/globals.css", "utf8"), { base: path.join(root, "app/styles"), onDependency() {} });
const candidates = new Scanner({ sources: [{ base: path.join(root, "app"), pattern: "**/*.{ts,tsx}", negated: false }, { base: path.join(root, "tests/fixtures"), pattern: "vendor-fixes-ui.tsx", negated: false }] }).scan();
await fs.writeFile(path.join(out, "style.css"), compiler.build(candidates));
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/public/")) {
    const file = path.join(root, url.pathname);
    try { res.end(await fs.readFile(file)); } catch { res.statusCode = 404; res.end(); }
    return;
  }
  const name = path.basename(url.pathname);
  if (name === "vendor-phone.heic") { res.end(await fs.readFile("tests/fixtures/vendor-phone.heic")); return; }
  if (name.endsWith(".js") || name === "style.css") {
    res.setHeader("Content-Type", name.endsWith(".js") ? "text/javascript" : "text/css");
    try { res.end(await fs.readFile(path.join(out, name))); } catch { res.statusCode = 404; res.end(); }
  } else res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script type="module" src="/vendor-fixes-ui.js"></script>');
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const errors = [];
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  for (const lang of ["ar", "en"]) for (const width of [390, 1280]) for (const screen of ["commission", "documents", "unavailable", "preview"]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`http://127.0.0.1:${port}/?lang=${lang}&screen=${screen}`);
    await page.locator("main").waitFor();
    const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    assert.ok(overflow.scroll <= overflow.client, `${screen} ${lang} ${width} overflows: ${JSON.stringify(overflow)}`);
    await page.screenshot({ path: path.join(out, `${screen}-${lang}-${width}.png`), fullPage: true });
    if (screen === "documents") assert.equal(await page.locator('input[type="file"]').count(), 3);
  }
  console.log("Rendered all 16 layout fixtures.");
  await page.goto(`http://127.0.0.1:${port}/?lang=en&screen=commission`);
  await page.getByRole("spinbutton", { name: "Store rate for Women's clothing (%)", exact: true }).fill("6.25");
  await page.getByRole("row").filter({ has: page.getByRole("spinbutton", { name: "Store rate for Women's clothing (%)", exact: true }) }).getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Commission saved and applied rates refreshed.", { exact: true }).waitFor();
  console.log("Verified row save and success toast.");
  const compression = await page.evaluate(async () => {
    const canvas = document.createElement("canvas"); canvas.width = 4800; canvas.height = 3200;
    const ctx = canvas.getContext("2d"); const image = ctx.createImageData(canvas.width, canvas.height);
    let random = 7;
    for (let i = 0; i < image.data.length; i += 4) { random = (random * 1664525 + 1013904223) >>> 0; image.data[i] = random & 255; image.data[i + 1] = (random >>> 8) & 255; image.data[i + 2] = (random >>> 16) & 255; image.data[i + 3] = 255; }
    ctx.putImageData(image, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.94));
    const file = new File([blob], "phone-photo", { type: "" });
    const result = await window.prepareVendorDocument(file, 1);
    return { before: file.size, after: result.size, mime: result.type };
  });
  assert.ok(compression.before > 5 * 1024 * 1024); assert.ok(compression.after <= 1024 * 1024); assert.equal(compression.mime, "image/jpeg");
  const heic = await page.evaluate(async () => {
    const input = await (await fetch("/vendor-phone.heic")).blob();
    const output = await window.prepareVendorDocument(new File([input], "iphone.heic", { type: "" }), 1);
    return { before: input.size, after: output.size, mime: output.type };
  });
  assert.equal(heic.mime, "image/jpeg"); assert.ok(heic.after <= 1024 * 1024);
  assert.deepEqual(errors, []);
  await fs.writeFile(path.join(out, "qa-results.json"), JSON.stringify({ screenshots: 16, overflow: false, rowSaveToast: true, compression, heic, errors }, null, 2));
  console.log(JSON.stringify({ screenshots: 16, compression, heic, errors }));
} finally {
  await browser.close(); server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
  for (const name of await fs.readdir(out)) if (/\.(js|css)$/.test(name)) await fs.unlink(path.join(out, name));
}
