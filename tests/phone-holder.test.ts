import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { findPhoneHolder, isPhoneConflict } from "../app/features/admin/phone-holder.server";

function fakeAdmin(taken: { data: unknown; error: unknown }, row: unknown) {
  const calls: string[] = [];
  const client = {
    rpc: async (name: string) => { calls.push(name); return taken; },
    from: (table: string) => {
      calls.push(table);
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) };
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

test("a free number is not looked up further", async () => {
  const { client, calls } = fakeAdmin({ data: false, error: null }, null);
  assert.deepEqual(await findPhoneHolder(client, "+201000000000"), { taken: false, holder: null });
  assert.deepEqual(calls, ["fn_signup_phone_taken"]);
});

test("a taken number names the account that holds it", async () => {
  const { client } = fakeAdmin({ data: true, error: null }, { id: "u1", full_name: " Sample ", email: "s@example.com" });
  assert.deepEqual(await findPhoneHolder(client, "+201000000000"), { taken: true, holder: { id: "u1", name: "Sample" } });
});

test("an account without a name is shown by its email", async () => {
  const { client } = fakeAdmin({ data: true, error: null }, { id: "u1", full_name: "", email: "s@example.com" });
  assert.equal((await findPhoneHolder(client, "+201000000000")).holder?.name, "s@example.com");
});

test("a failed check does not block the creation", async () => {
  const { client } = fakeAdmin({ data: null, error: { message: "down" } }, null);
  assert.equal((await findPhoneHolder(client, "+201000000000")).taken, false);
});

test("only the phone index counts as a phone conflict", () => {
  assert.equal(isPhoneConflict({ code: "23505", message: 'duplicate key value violates unique constraint "profiles_phone_key"' }), true);
  assert.equal(isPhoneConflict({ code: "23505", message: 'duplicate key value violates unique constraint "other_key"' }), false);
  assert.equal(isPhoneConflict(null), false);
});
