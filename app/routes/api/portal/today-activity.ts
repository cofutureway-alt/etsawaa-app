import type { ActionFunctionArgs } from "react-router";
import { portalDayNumbers, portalPostOnly } from "~/lib/portal-day.server";

/**
 * Hug staff portal "today's activity" (Private 2, item 29): per staff member, which of
 * their merchants added / published products on a Cairo day. Data: fn_portal_today_activity.
 */
export const loader = () => portalPostOnly();

export const action = ({ request }: ActionFunctionArgs) =>
  portalDayNumbers(request, "today-activity", "fn_portal_today_activity");
