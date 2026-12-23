import type { ActionFunctionArgs } from "react-router";
import { portalDayNumbers, portalPostOnly } from "~/lib/portal-day.server";

/**
 * Hug team app, administrator home screen: products added per month, per store and per staff member,
 * up to a Cairo day. Data: fn_portal_team_stats.
 */
export const loader = () => portalPostOnly();

export const action = ({ request }: ActionFunctionArgs) =>
  portalDayNumbers(request, "team-stats", "fn_portal_team_stats");
