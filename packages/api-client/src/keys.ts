/** One name per thing the clients read, so a change anywhere refreshes the right screens. */
export const keys = {
  me: ["me"],
  today: ["today"],
  tasks: ["tasks"],
  planner: ["planner"],
  commitments: ["commitments"],
  life: ["life"],
  memories: ["memories"],
  agents: ["agents"],
  runs: ["runs"],
  approvals: ["approvals"],
  drafts: ["drafts"],
  activity: ["activity"],
  insights: ["insights"],
  notifications: ["notifications"],
  reviews: ["reviews"],
  research: ["research"],
  integrations: ["integrations"],
  reminders: ["reminders"],
  conversations: ["conversations"],
  messages: ["messages"],
  usage: ["usage"],
  files: ["files"],
  tools: ["tools"],
  servers: ["servers"],
  actions: ["actions"],
} as const satisfies Record<string, readonly string[]>;

export type Topic = keyof typeof keys;

/** Which screens a changed table touches. Realtime says "something changed", nothing more. */
export const TABLE_TOPICS: Record<string, readonly Topic[]> = {
  profiles: ["me", "today"],
  life_areas: ["life"],
  responsibilities: ["life"],
  rhythms: ["life", "planner", "today"],
  goals: ["life"],
  projects: ["life"],
  people: ["life"],
  habits: ["life", "planner", "today"],
  habit_logs: ["life"],
  tasks: ["tasks", "planner", "today"],
  events: ["planner", "today"],
  time_blocks: ["planner", "today", "tasks", "messages"],
  commitments: ["commitments", "today", "planner"],
  decisions: ["life"],
  memories: ["memories"],
  agent_settings: ["agents"],
  agent_runs: ["agents", "runs"],
  approvals: ["approvals", "today", "life"],
  drafts: ["drafts", "approvals"],
  insights: ["insights", "today"],
  notifications: ["notifications", "today"],
  reviews: ["reviews", "today"],
  research_items: ["research"],
  questions: ["today", "messages"],
  reminders: ["reminders", "today", "planner"],
  messages: ["messages", "conversations"],
  files: ["files"],
  actions: ["actions", "messages", "approvals"],
};

/** What to ask for again when a table changes. Every change is also written to the activity log. */
export const topicsFor = (table: string): readonly Topic[] => [
  ...(TABLE_TOPICS[table] ?? []),
  "activity",
];
