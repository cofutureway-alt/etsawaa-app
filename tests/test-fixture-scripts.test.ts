import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const scriptsDir = new URL("../scripts/", import.meta.url);

async function loadHelper() {
  const url = new URL("lib/test-fixtures.mjs", scriptsDir).href;
  return (await import(url)) as {
    randomPassword: () => string;
    trackFixtureUsers: (client: unknown) => {
      created: Array<{ id: string; email: string }>;
      track: (id: string | undefined, email?: string) => void;
      cleanup: () => Promise<number>;
    };
  };
}

function braceBlock(source: string, open: number): string {
  let depth = 0;
  let i = open;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      i = source.indexOf("\n", i);
      if (i === -1) break;
      continue;
    }
    if (ch === "/" && next === "*") {
      i = source.indexOf("*/", i + 2);
      if (i === -1) break;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < source.length) {
        if (source[i] === "\\") i += 2;
        else if (source[i] === quote) { i += 1; break; }
        else i += 1;
      }
      continue;
    }
    if (ch === "{") depth += 1;
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
    }
    i += 1;
  }
  throw new Error("unbalanced brace block");
}

function finallyBlocks(source: string): string[] {
  const blocks: string[] = [];
  const re = /(?:\bfinally\s*\{|\.finally\(\s*(?:async\s*)?\(\s*\)\s*=>\s*\{)/g;
  for (let match = re.exec(source); match; match = re.exec(source)) {
    blocks.push(braceBlock(source, source.indexOf("{", match.index)));
  }
  return blocks;
}

test("randomPassword is long, unique per call and meets a digit and symbol policy", async () => {
  const { randomPassword } = await loadHelper();
  const a = randomPassword();
  const b = randomPassword();
  assert.notEqual(a, b);
  assert.ok(a.length >= 32);
  assert.match(a, /[a-z]/);
  assert.match(a, /[A-Z]/);
  assert.match(a, /[0-9]/);
  assert.match(a, /[^A-Za-z0-9]/);
});

test("trackFixtureUsers deletes every created user, ignores already-deleted users and throws when a delete fails", async () => {
  const { trackFixtureUsers } = await loadHelper();
  const deleted: string[] = [];
  let n = 0;
  const admin = {
    createUser: async (attrs: { email: string }) => {
      n += 1;
      return { data: { user: { id: `id-${n}`, email: attrs.email } }, error: null };
    },
    deleteUser: async (id: string) => {
      deleted.push(id);
      if (id === "id-1") return { error: { message: "boom", status: 500 } };
      if (id === "id-2") return { error: { message: "User not found", status: 404 } };
      return { error: null };
    },
  };
  const tracker = trackFixtureUsers({ auth: { admin } });
  await admin.createUser({ email: "one@etsawaa-e2e.com" });
  await admin.createUser({ email: "two@etsawaa-e2e.com" });
  await admin.createUser({ email: "three@etsawaa-e2e.com" });
  assert.equal(tracker.created.length, 3);

  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => { warnings.push(args.join(" ")); };
  let caught: unknown;
  try {
    await tracker.cleanup();
  } catch (err) {
    caught = err;
  } finally {
    console.warn = originalWarn;
  }
  assert.ok(caught instanceof Error);
  assert.match(caught.message, /one@etsawaa-e2e\.com/);
  assert.match(caught.message, /id-1/);
  assert.deepEqual(deleted, ["id-1", "id-2", "id-3"]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /one@etsawaa-e2e\.com/);
});

test("trackFixtureUsers can register a user created outside admin.createUser", async () => {
  const { trackFixtureUsers } = await loadHelper();
  const deleted: string[] = [];
  const admin = {
    createUser: async () => ({ data: { user: null }, error: null }),
    deleteUser: async (id: string) => { deleted.push(id); return { error: null }; },
  };
  const tracker = trackFixtureUsers({ auth: { admin } });
  tracker.track("signup-1", "signup@etsawaa-e2e.com");
  tracker.track(undefined, "never-created@etsawaa-e2e.com");
  await tracker.cleanup();
  assert.deepEqual(deleted, ["signup-1"]);
});

test("scripts that create auth users use a random password and delete the users in a finally block", async () => {
  const files = (await readdir(scriptsDir)).filter((f) => f.endsWith(".mjs") || f.endsWith(".cjs"));
  let checked = 0;
  for (const file of files) {
    const source = await readFile(new URL(file, scriptsDir), "utf8");
    if (!/auth\.admin\.createUser\(/.test(source)) continue;
    checked += 1;
    assert.doesNotMatch(source, /(PWD|PASSWORD|PASS_PWD|PROBE_PASS)\s*=\s*["'`][^"'`$]+["'`]\s*;/, `${file}: fixed password constant`);
    assert.doesNotMatch(source, /password:\s*["'](?!wrong["'])[^"']+["']/, `${file}: fixed password literal`);
    assert.match(source, /randomPassword\(\)|randomBytes\(/, `${file}: password must be random per run`);
    const cleanups = finallyBlocks(source).filter((block) => /fixtures\.cleanup\(\)/.test(block));
    assert.ok(cleanups.length > 0, `${file}: fixtures.cleanup() must run inside a finally block`);
  }
  assert.ok(checked >= 33, `expected to check every fixture script, checked ${checked}`);
});

test("rls-test-suite.sql leaves no usable fixture account", async () => {
  const sql = await readFile(new URL("rls-test-suite.sql", scriptsDir), "utf8");
  assert.doesNotMatch(sql, /crypt\(\s*'/);
  assert.equal((sql.match(/crypt\(gen_random_uuid\(\)::text, gen_salt\('bf'\)\)/g) ?? []).length, 4);
  assert.match(sql, /^begin;$/m);
  assert.match(sql.trimEnd(), /rollback;$/);
  assert.doesNotMatch(sql, /^commit;$/m);
});
