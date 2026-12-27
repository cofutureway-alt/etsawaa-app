import type { ActionFunctionArgs } from "react-router";
import { portalDayNumbers, portalPostOnly } from "~/lib/portal-day.server";

/**
 * Hug administrators' home screen: merchants' sales since the start and this month, up to a Cairo day.
 * Data: fn_portal_sales. Hug asks for it only for administrators.
 */
export const loader = () => portalPostOnly();

export const action = ({ request }: ActionFunctionArgs) =>
  portalDayNumbers(request, "sales", "fn_portal_sales");
