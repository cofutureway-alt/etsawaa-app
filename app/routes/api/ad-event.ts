import type { ActionFunctionArgs } from "react-router";
import { data } from "react-router";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";
import { getAdEventSalt } from "~/lib/env.server";
import { logServerError } from "~/lib/error-log.server";
import { recordAdRequest } from "~/features/ads/ad-event.server";
import { BodyTooLargeError, tooLarge } from "~/lib/body-limit.server";

/**
 * POST /api/ad-event  { id, kind: "view" | "click" } — counts an impression or a
 * click on a live paid placement (fn_ad_event ignores anything not live). The
 * client sends each view once per browser session.
 */
export async function action({ request }: ActionFunctionArgs) {
  try {
    await recordAdRequest(request, {
      admin: getSupabaseAdminClient(), client: createSupabaseServerClient(request).client, salt: getAdEventSalt(),
    });
    return data({ ok: true });
  } catch (error) {
    if (error instanceof BodyTooLargeError) return tooLarge({ ok: false, reason: "payload_too_large" });
    await logServerError(error, { request });
    return data({ ok: false }, { status: 500 });
  }
}
