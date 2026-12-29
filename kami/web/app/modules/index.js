// The modules the shell can show, in their default order within each dock.
import objects from "./objects.js";
import look from "./look.js";
import inspector from "./inspector.js";
import controls from "./controls.js";
import connections from "./connections.js";
import mcp from "./mcp.js";
import timeline from "./timeline.js";
import plots from "./plots.js";
import log from "./log.js";
import flow from "./flow.js";
import chat from "./chat.js";

export const MODULES = [objects, inspector, look, controls, connections, mcp, timeline, plots, log, chat, flow];
