// Offline UI verification: bundles the real editor without Vite, env files or Supabase.
import fs from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { chromium } from "playwright-core";

const root = process.cwd();
const out = path.join(root, "evidence/commission-simplify-2026-11-29");
await fs.mkdir(out, { recursive: true });
await build({ entryPoints: ["tests/fixtures/vendor-fixes-ui.tsx"], bundle: true, platform: "browser", format: "esm", outdir: out,
  splitting: true, define: { "process.env.NODE_ENV": '"development"' }, tsconfig: "tsconfig.json" });
const compiler = await compile(await fs.readFile("app/styles/globals.css", "utf8"), { base: path.join(root, "app/styles"), onDependency() {} });
const candidates = new Scanner({ sources: [{ base: path.join(root, "app"), pattern: "**/*.{ts,tsx}", negated: false }] }).scan();
await fs.writeFile(path.join(out, "style.css"), compiler.build(candidates));
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const name = path.basename(url.pathname);
  if (name.endsWith(".js") || name === "style.css" || url.pathname.startsWith("/public/")) {
    res.setHeader("Content-Type", name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : "font/woff2");
    try { res.end(await fs.readFile(url.pathname.startsWith("/public/") ? path.join(root, url.pathname) : path.join(out, name))); }
    catch { res.statusCode = 404; res.end(); }
  } else res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root"></div><script type="module" src="/vendor-fixes-ui.js"></script>');
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/?screen=commission`;
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const errors = [];
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  for (const lang of ["ar", "en"]) for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}&lang=${lang}`);
    await page.getByRole("table").waitFor();
    assert.equal(await page.getByRole("table").count(), 1);
    // phones show each row as a card with its own labels; the header row is desktop-only
    assert.equal(await page.getByRole("columnheader").count(), width < 640 ? 0 : 4);
    assert.equal(await page.locator('th[scope="rowgroup"]').count(), 2);
    assert.equal(await page.getByRole("radio").count(), 0);
    assert.equal(await page.getByRole("spinbutton").count(), 3);
    assert.equal(await page.getByText(/vendorCommission\./).count(), 0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false, `${lang} ${width}: page overflow`);
    const indents = await page.locator('tbody th[scope="row"]').evaluateAll((rows) => rows.slice(0, 2).map((row) => parseFloat(getComputedStyle(row).paddingInlineStart)));
    assert.ok(indents[1] > indents[0], `${lang}: deeper category indentation`);
    await page.screenshot({ path: path.join(out, `commission-${lang}-${width}.png`), fullPage: true });
  }
  for (const lang of ["ar", "en"]) {
    await page.goto(`${base}&lang=${lang}`);
    const inputs = page.getByRole("spinbutton");
    const firstRow = inputs.nth(0).locator("xpath=ancestor::tr");
    const saveAll = page.getByRole("button", { name: lang === "ar" ? "حفظ جميع التغييرات" : "Save all changes", exact: true });
    const success = lang === "ar" ? "تم حفظ العمولة وتحديث النسب المطبّقة." : "Commission saved and applied rates refreshed.";
    assert.equal(await saveAll.isDisabled(), true);
    // A row save preserves a different row's unsaved edit.
    await inputs.nth(1).fill("8.25");
    await inputs.nth(0).fill("6.25");
    await firstRow.getByRole("button").click();
    await page.waitForFunction(() => Boolean(window.commissionSubmission));
    await page.getByText(success, { exact: true }).waitFor();
    assert.equal(await inputs.nth(1).inputValue(), "8.25");
    assert.equal(await firstRow.getByRole("cell").last().locator("[data-rate]").textContent(), "6.25%");
    const submission = await page.evaluate(() => window.commissionSubmission);
    assert.equal(submission.scope, "row");
    assert.equal("mode" in submission, false);
    assert.equal("fixed_percent" in submission, false);
    assert.deepEqual(JSON.parse(submission.overrides), [{ category_id: "sub", percent: "6.25" }]);
    await saveAll.click();
    await page.waitForFunction(() => window.commissionSubmission?.scope === "bulk");
    await inputs.nth(0).waitFor({ state: "visible" });
    await page.waitForFunction(() => [...document.querySelectorAll('input[type="number"]')].every((input) => !input.disabled));
    assert.equal(await inputs.nth(1).inputValue(), "8.25");
    assert.equal(await saveAll.isDisabled(), true);
    // Invalid precision stays editable and produces a translated error.
    await inputs.nth(0).fill("2.333");
    await firstRow.getByRole("button").click();
    await page.getByText(lang === "ar" ? "أدخل نسبة من 0 إلى 100، وبمنزلتين عشريتين كحد أقصى." : "Enter a rate from 0 to 100 with no more than two decimal places.", { exact: true }).waitFor();
    assert.equal(await inputs.nth(0).inputValue(), "2.333");
    // Clearing a deeper rate reveals its parent's store-specific rate.
    await inputs.nth(0).fill("6.25");
    await inputs.nth(1).fill("");
    await saveAll.click();
    await page.waitForFunction(() => JSON.parse(window.commissionSubmission?.overrides ?? "[]").some((item) => item.category_id === "child" && item.percent === ""));
    await page.waitForFunction(() => [...document.querySelectorAll('input[type="number"]')].every((input) => !input.disabled));
    assert.equal(await inputs.nth(1).locator("xpath=ancestor::tr").getByRole("cell").last().locator("[data-rate]").textContent(), "6.25%");
    await page.goto(`${base}&lang=${lang}&noReduction`);
    assert.equal(await page.getByText(lang === "ar" ? /يُخصم تخفيض المستوى/ : /The level discount/).count(), 0);
    await page.goto(`${base}&lang=${lang}&readOnly`);
    assert.equal(await page.getByRole("spinbutton").nth(0).isDisabled(), true);
    await page.goto(`${base}&lang=${lang}&unavailable`);
    assert.equal(await page.getByRole("spinbutton").nth(0).isDisabled(), true);
    assert.equal(await page.getByRole("alert").count(), 1);
    await page.goto(`${base}&lang=${lang}&empty`);
    assert.equal(await page.getByRole("table").count(), 0);
    await page.goto(`${base}&lang=${lang}&saveError`);
    await page.getByRole("spinbutton").nth(0).fill("7");
    await page.getByRole("spinbutton").nth(0).locator("xpath=ancestor::tr").getByRole("button").click();
    await page.getByText(lang === "ar" ? "القسم غير متاح لهذا المتجر. حدّث الصفحة وراجع الأقسام المختارة." : "This category is unavailable for this store. Refresh the page and check the selected categories.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("spinbutton").nth(0).inputValue(), "7");
  }
  assert.deepEqual(errors, []);
  const result = { screenshots: 4, languages: ["ar", "en"], widths: [390, 1280], groupedSingleTable: true, rowAndBulkSave: true,
    validationAndTranslatedToasts: true, ancestorInheritance: true, conditionalReduction: true, readOnlyUnavailableEmpty: true, pageOverflow: false, errors };
  await fs.writeFile(path.join(out, "qa-results.json"), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  await browser.close(); server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
  for (const name of await fs.readdir(out)) if (/\.(js|css)$/.test(name)) await fs.unlink(path.join(out, name));
}
