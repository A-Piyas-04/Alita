import type { Integration, ToolInfo, ToolLevel } from "./types";

/** Calendars have a page of their own. */
export const isCalendar = (i: Pick<Integration, "provider">) =>
  i.provider === "google_calendar" || i.provider === "ics";

export const GITHUB_HELP =
  "Make a fine-grained token in GitHub, under Settings, Developer settings. Choose your repositories, with read access to contents, pull requests and actions, and write access to issues.";
export const SERVERS_HELP =
  "Any server that speaks MCP over the web. I ask before I use its tools, and what it gets is what you see in the question.";
export const TOOLS_HELP =
  "Reading and preparing I do on my own. What changes something elsewhere I ask about first, unless you say otherwise.";
export const SENDING_OFF = "Switched off on this server. I prepare it, and you send it.";

export function gmailWords(status: Integration["status"]): string {
  switch (status) {
    case "connected":
      return "I can look through your mail and leave drafts there.";
    case "needs_reauth":
      return "Google signed me out. Connect it again.";
    case "unavailable":
      return "Not set up on this server yet.";
    default:
      return "Lets me look through your mail when you ask, and leave drafts for you to send.";
  }
}

/** The tools of one connection, under a name people know. */
const GROUPS: Record<string, string> = {
  web: "Reading the web",
  papers: "Scientific papers",
  news: "Tech news",
  files: "Your files",
  alita: "Your plan",
  github: "GitHub",
  email: "Gmail",
  device: "Your devices",
  computer: "Your computer",
};
export interface ToolGroup {
  id: string;
  label: string;
  ready: boolean;
  tools: ToolInfo[];
}
export function toolGroups(tools: readonly ToolInfo[], servers: Record<string, string> = {}) {
  const groups = new Map<string, ToolGroup>();
  for (const tool of tools) {
    const slug = tool.group.replace(/^mcp\./, "");
    const label = GROUPS[tool.group] ?? servers[slug] ?? slug;
    const group = groups.get(tool.group) ?? { id: tool.group, label, ready: false, tools: [] };
    group.tools.push(tool);
    group.ready ||= tool.ready;
    groups.set(tool.group, group);
  }
  return [...groups.values()];
}

export const TOOL_LEVEL: Record<ToolLevel, string> = {
  auto: "On my own",
  ask: "Ask me first",
  never: "Never",
};
