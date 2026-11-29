import { data, type LoaderFunctionArgs } from "react-router";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { campaignDays, type AdDay } from "~/features/ads/daily-stats";
import { logServerError } from "~/lib/error-log.server";

/** Campaign and daily reads both use the viewer's RLS-scoped client. */
export async function loader({ request }: LoaderFunctionArgs) {
  const headers = { "Cache-Control": "private, no-store" };
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return data({ days: [], failed: true }, { status: 400, headers });
  const { client } = createSupabaseServerClient(request);
  if (!client) return data({ days: [], failed: true }, { status: 503, headers });
  const { data: campaign, error } = await client.from("ad_campaigns").select("started_at, ends_at").eq("id", id).maybeSingle();
  if (error) {
    await logServerError(error, { request });
    return data({ days: [], failed: true }, { status: 500, headers });
  }
  if (!campaign) return data({ days: [], failed: true }, { status: 404, headers });
  const days = campaignDays(campaign.started_at, campaign.ends_at, []);
  if (!days.length) return data({ days, failed: false }, { headers });
  const result = await client.from("ad_campaign_daily").select("day, views, clicks")
    .eq("campaign_id", id).gte("day", days[0]!.day).lte("day", days[days.length - 1]!.day).order("day").limit(30);
  if (result.error) await logServerError(result.error, { request });
  return data({ days: campaignDays(campaign.started_at, campaign.ends_at, (result.data ?? []) as AdDay[]), failed: !!result.error }, { headers });
}
