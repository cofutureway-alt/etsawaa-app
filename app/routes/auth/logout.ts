import type { ActionFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requireLang } from "~/lib/lang.server";
import { clearSwitchCookie, readSwitchCookie } from "~/lib/account-switch.server";

/** POST /:lang/auth/logout — real Supabase signOut + cookie clearing. */
export async function action({ request, params }: ActionFunctionArgs) {
  const lang = requireLang(params);
  const { client, headers } = createSupabaseServerClient(request);
  if (client) {
    const open = readSwitchCookie(request);
    if (open) {
      await client.rpc("fn_switch_end", { p_id: open.id });
      headers.append("Set-Cookie", clearSwitchCookie());
    }
    await client.auth.signOut();
  }
  return redirect(`/${lang}`, { headers });
}

export async function loader() {
  // Logout is POST-only (CSRF-safe).
  throw new Response("Method Not Allowed", { status: 405 });
}
