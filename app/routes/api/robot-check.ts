import { data } from "react-router";
import { createRobotChallenge } from "~/lib/robot-check.server";

/** GET /api/robot-check — a fresh "I'm not a robot" challenge (see lib/robot-check.ts). */
export const loader = () => data(createRobotChallenge(), { headers: { "Cache-Control": "private, no-store" } });
