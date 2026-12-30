import { type Api, newId, unwrap } from "./client";
import type { components, paths } from "./schema";
import type {
  AgentSlug,
  ApprovalEdit,
  HowItWent,
  Memory,
  ProfilePatch,
  TaskIn,
  TaskPatch,
  ToolLevel,
} from "./types";

type S = components["schemas"];
type Scope = S["ReplanIn"]["scope"];
type NewFile = Partial<S["Body_add_file"]>;

/** Things in the Life Hub that share the same three calls. */
export interface LifeKinds {
  areas: { in: S["AreaIn"]; patch: S["AreaPatch"] };
  responsibilities: { in: S["ResponsibilityIn"]; patch: S["ResponsibilityPatch"] };
  goals: { in: S["GoalIn"]; patch: S["GoalPatch"] };
  projects: { in: S["ProjectIn"]; patch: S["ProjectPatch"] };
  people: { in: S["PersonIn"]; patch: S["PersonPatch"] };
  habits: { in: S["HabitIn"]; patch: S["HabitPatch"] };
  decisions: { in: S["DecisionIn"]; patch: S["DecisionPatch"] };
  rhythms: { in: S["RhythmIn"]; patch: S["RhythmPatch"] };
}
export type LifeKind = keyof LifeKinds;

/** Every request the apps make, by name. Creates carry a key, so a retry can't make two. */
export function createCalls(api: Api) {
  const once = () => ({ "idempotency-key": newId() });

  /** The three life calls differ only in their address, which the generated types can't express. */
  const life = api as unknown as Record<
    "POST" | "PATCH" | "DELETE",
    (path: string, init: object) => ReturnType<Api["DELETE"]>
  >;
  const idName: Record<LifeKind, string> = {
    areas: "area_id",
    responsibilities: "responsibility_id",
    goals: "goal_id",
    projects: "project_id",
    people: "person_id",
    habits: "habit_id",
    decisions: "decision_id",
    rhythms: "rhythm_id",
  };
  const lifePath = (kind: LifeKind) => `/v1/${kind}/{${idName[kind]}}`;

  return {
    // ---- me
    me: () => unwrap(api.GET("/v1/me")),
    updateMe: (body: ProfilePatch) => unwrap(api.PATCH("/v1/me", { body })),
    leave: () =>
      unwrap(api.DELETE("/v1/me", { params: { query: { confirm: "delete everything" } } })),
    exportData: () => unwrap(api.GET("/v1/export")),
    saveDevice: (device_id: string, body: S["DeviceIn"]) =>
      unwrap(api.PUT("/v1/devices/{device_id}", { params: { path: { device_id } }, body })),
    dropDevice: (device_id: string) =>
      unwrap(api.DELETE("/v1/devices/{device_id}", { params: { path: { device_id } } })),
    devices: () => unwrap(api.GET("/v1/devices")),
    showUp: (device_id: string, body: S["DeviceHands"]) =>
      unwrap(api.PUT("/v1/devices/{device_id}/hands", { params: { path: { device_id } }, body })),
    takeJobs: (device_id: string) =>
      unwrap(api.POST("/v1/devices/{device_id}/take", { params: { path: { device_id } } })),
    reportJob: (device_id: string, body: S["DeviceReport"]) =>
      unwrap(api.POST("/v1/devices/{device_id}/report", { params: { path: { device_id } }, body })),
    reminders: () => unwrap(api.GET("/v1/reminders/upcoming")),
    usage: () => unwrap(api.GET("/v1/ai/usage")),

    // ---- chat
    send: (body: S["ChatIn"]) => unwrap(api.POST("/v1/chat", { body })),
    conversations: (agent?: AgentSlug) =>
      unwrap(api.GET("/v1/conversations", { params: { query: { agent } } })),
    messages: (conversation_id: string, before?: string) =>
      unwrap(
        api.GET("/v1/conversations/{conversation_id}/messages", {
          params: { path: { conversation_id }, query: { before, limit: 30 } },
        }),
      ),

    skipQuestion: (question_id: string) =>
      unwrap(api.POST("/v1/questions/{question_id}/skip", { params: { path: { question_id } } })),

    voiceSession: (mode: S["VoiceSessionIn"]["mode"]) =>
      unwrap(api.POST("/v1/voice/session", { body: { mode } })),

    transcribe: (audio: Blob, language: string) =>
      unwrap(
        api.POST("/v1/voice/transcribe", {
          body: { audio: "", language },
          bodySerializer: () => {
            const form = new FormData();
            form.append("audio", audio, "speech");
            form.append("language", language);
            return form;
          },
        }),
      ),

    // ---- reminders the user set
    ownReminders: () => unwrap(api.GET("/v1/own-reminders")),
    createOwnReminder: (body: S["OwnReminderIn"], key = newId()) =>
      unwrap(
        api.POST("/v1/own-reminders", { params: { header: { "idempotency-key": key } }, body }),
      ),
    updateOwnReminder: (reminder_id: string, body: S["OwnReminderPatch"]) =>
      unwrap(
        api.PATCH("/v1/own-reminders/{reminder_id}", { params: { path: { reminder_id } }, body }),
      ),
    cancelOwnReminder: (reminder_id: string) =>
      unwrap(api.DELETE("/v1/own-reminders/{reminder_id}", { params: { path: { reminder_id } } })),

    // ---- planner
    tasks: (query: paths["/v1/tasks"]["get"]["parameters"]["query"] = {}) =>
      unwrap(api.GET("/v1/tasks", { params: { query } })),
    task: (task_id: string) =>
      unwrap(api.GET("/v1/tasks/{task_id}", { params: { path: { task_id } } })),
    createTask: (body: TaskIn, key = newId()) =>
      unwrap(api.POST("/v1/tasks", { params: { header: { "idempotency-key": key } }, body })),
    updateTask: (task_id: string, body: TaskPatch) =>
      unwrap(api.PATCH("/v1/tasks/{task_id}", { params: { path: { task_id } }, body })),
    deleteTask: (task_id: string) =>
      unwrap(api.DELETE("/v1/tasks/{task_id}", { params: { path: { task_id } } })),
    completeTask: (task_id: string, actual_minutes?: number) =>
      unwrap(
        api.POST("/v1/tasks/{task_id}/complete", {
          params: { path: { task_id } },
          body: { actual_minutes },
        }),
      ),
    postponeTask: (task_id: string, not_before: string) =>
      unwrap(
        api.POST("/v1/tasks/{task_id}/postpone", {
          params: { path: { task_id } },
          body: { not_before },
        }),
      ),
    recoverTask: (task_id: string) =>
      unwrap(api.POST("/v1/tasks/{task_id}/recover", { params: { path: { task_id } } })),
    setDependencies: (task_id: string, depends_on: string[]) =>
      unwrap(
        api.PUT("/v1/tasks/{task_id}/dependencies", {
          params: { path: { task_id } },
          body: { depends_on },
        }),
      ),
    planner: (from: string, to: string) =>
      unwrap(api.GET("/v1/planner", { params: { query: { from, to } } })),
    replan: (scope: Scope) => unwrap(api.POST("/v1/planner/replan", { body: { scope } })),
    applyPlan: (proposal_id: string) =>
      unwrap(api.POST("/v1/planner/apply", { body: { proposal_id } })),
    event: (event_id: string) =>
      unwrap(api.GET("/v1/events/{event_id}", { params: { path: { event_id } } })),
    createEvent: (body: S["EventIn"]) =>
      unwrap(api.POST("/v1/events", { params: { header: once() }, body })),
    updateEvent: (event_id: string, body: S["EventPatch"]) =>
      unwrap(api.PATCH("/v1/events/{event_id}", { params: { path: { event_id } }, body })),
    deleteEvent: (event_id: string) =>
      unwrap(api.DELETE("/v1/events/{event_id}", { params: { path: { event_id } } })),
    createBlock: (body: S["BlockIn"]) =>
      unwrap(api.POST("/v1/blocks", { params: { header: once() }, body })),
    updateBlock: (block_id: string, body: S["BlockPatch"]) =>
      unwrap(api.PATCH("/v1/blocks/{block_id}", { params: { path: { block_id } }, body })),
    /** How planned work went. She answers in the chat, and plans again what didn't happen. */
    checkIn: (block_id: string, how: HowItWent) =>
      unwrap(
        api.POST("/v1/blocks/{block_id}/check-in", {
          params: { path: { block_id } },
          body: { how },
        }),
      ),
    deleteBlock: (block_id: string) =>
      unwrap(api.DELETE("/v1/blocks/{block_id}", { params: { path: { block_id } } })),

    // ---- promises
    commitments: () => unwrap(api.GET("/v1/commitments")),
    createCommitment: (body: S["CommitmentIn"]) =>
      unwrap(api.POST("/v1/commitments", { params: { header: once() }, body })),
    updateCommitment: (commitment_id: string, body: S["CommitmentPatch"]) =>
      unwrap(
        api.PATCH("/v1/commitments/{commitment_id}", { params: { path: { commitment_id } }, body }),
      ),
    theyAgreed: (commitment_id: string, new_due_at: string) =>
      unwrap(
        api.POST("/v1/commitments/{commitment_id}/confirm-new-date", {
          params: { path: { commitment_id } },
          body: { new_due_at },
        }),
      ),
    theySaidNo: (commitment_id: string) =>
      unwrap(
        api.POST("/v1/commitments/{commitment_id}/declined", {
          params: { path: { commitment_id } },
        }),
      ),
    recoverCommitment: (commitment_id: string) =>
      unwrap(
        api.POST("/v1/commitments/{commitment_id}/recover", {
          params: { path: { commitment_id } },
        }),
      ),

    // ---- life
    life: () => unwrap(api.GET("/v1/life")),
    createLife: <K extends LifeKind>(kind: K, body: LifeKinds[K]["in"]) =>
      unwrap(life.POST(`/v1/${kind}`, { params: { header: once() }, body })),
    updateLife: <K extends LifeKind>(kind: K, id: string, body: LifeKinds[K]["patch"]) =>
      unwrap(life.PATCH(lifePath(kind), { params: { path: { [idName[kind]]: id } }, body })),
    archiveLife: (kind: Exclude<LifeKind, "decisions">, id: string) =>
      unwrap(life.DELETE(lifePath(kind), { params: { path: { [idName[kind]]: id } } })),
    logHabit: (habit_id: string, done: boolean, done_on?: string) =>
      unwrap(
        api.POST("/v1/habits/{habit_id}/log", {
          params: { path: { habit_id } },
          body: { done, done_on },
        }),
      ),

    // ---- memory and research
    memories: (q?: string, kind?: Memory["kind"]) =>
      unwrap(api.GET("/v1/memories", { params: { query: { q: q || undefined, kind } } })),
    memory: (memory_id: string) =>
      unwrap(api.GET("/v1/memories/{memory_id}", { params: { path: { memory_id } } })),
    createMemory: (body: S["MemoryIn"]) => unwrap(api.POST("/v1/memories", { body })),
    updateMemory: (memory_id: string, body: S["MemoryPatch"]) =>
      unwrap(api.PATCH("/v1/memories/{memory_id}", { params: { path: { memory_id } }, body })),
    deleteMemory: (memory_id: string) =>
      unwrap(api.DELETE("/v1/memories/{memory_id}", { params: { path: { memory_id } } })),
    research: () => unwrap(api.GET("/v1/research")),
    askResearch: (question: string) => unwrap(api.POST("/v1/research", { body: { question } })),

    // ---- trust
    agents: () => unwrap(api.GET("/v1/agents")),
    /** Which of them are thinking at this very moment. */
    working: () => unwrap(api.GET("/v1/agents/working")),
    updateAgent: (slug: AgentSlug, body: S["AgentPatch"]) =>
      unwrap(api.PATCH("/v1/agents/{slug}", { params: { path: { slug } }, body })),
    runs: (slug: AgentSlug, cursor?: string) =>
      unwrap(api.GET("/v1/agents/{slug}/runs", { params: { path: { slug }, query: { cursor } } })),
    approvals: (status: "pending" | undefined = "pending", cursor?: string) =>
      unwrap(api.GET("/v1/approvals", { params: { query: { status, cursor } } })),
    approval: (approval_id: string) =>
      unwrap(api.GET("/v1/approvals/{approval_id}", { params: { path: { approval_id } } })),
    approve: (approval_id: string, edits?: ApprovalEdit) =>
      unwrap(
        api.POST("/v1/approvals/{approval_id}/approve", {
          params: { path: { approval_id } },
          body: { edits: edits ?? null },
        }),
      ),
    reject: (approval_id: string) =>
      unwrap(api.POST("/v1/approvals/{approval_id}/reject", { params: { path: { approval_id } } })),
    drafts: () => unwrap(api.GET("/v1/drafts")),
    updateDraft: (draft_id: string, body: S["DraftPatch"]) =>
      unwrap(api.PATCH("/v1/drafts/{draft_id}", { params: { path: { draft_id } }, body })),
    draftSent: (draft_id: string) =>
      unwrap(api.POST("/v1/drafts/{draft_id}/sent", { params: { path: { draft_id } } })),
    activity: (cursor?: string, actor?: string) =>
      unwrap(api.GET("/v1/activity", { params: { query: { cursor, actor } } })),
    undo: (activity_id: string) =>
      unwrap(api.POST("/v1/activity/{activity_id}/undo", { params: { path: { activity_id } } })),

    // ---- proactive
    today: () => unwrap(api.GET("/v1/today")),
    act: (insight_id: string, action: string) =>
      unwrap(
        api.POST("/v1/insights/{insight_id}/act", {
          params: { path: { insight_id } },
          body: { action },
        }),
      ),
    dismiss: (insight_id: string) =>
      unwrap(api.POST("/v1/insights/{insight_id}/dismiss", { params: { path: { insight_id } } })),
    snooze: (insight_id: string, until?: string) =>
      unwrap(
        api.POST("/v1/insights/{insight_id}/snooze", {
          params: { path: { insight_id } },
          body: { until },
        }),
      ),
    notifications: (cursor?: string) =>
      unwrap(api.GET("/v1/notifications", { params: { query: { cursor } } })),
    markRead: (ids?: string[]) => unwrap(api.POST("/v1/notifications/read", { body: { ids } })),
    reviews: () => unwrap(api.GET("/v1/reviews")),

    // ---- calendars
    integrations: () => unwrap(api.GET("/v1/integrations")),
    connectIcs: (url: string) => unwrap(api.POST("/v1/integrations/ics", { body: { url } })),
    googleStart: () => unwrap(api.GET("/v1/integrations/google/start")),
    gmailStart: () => unwrap(api.GET("/v1/integrations/gmail/start")),
    connectGithub: (token: string) =>
      unwrap(api.POST("/v1/integrations/github", { body: { token } })),
    disconnect: (provider: S["Integration"]["provider"]) =>
      unwrap(api.DELETE("/v1/integrations/{provider}", { params: { path: { provider } } })),
    chooseCalendars: (ids: string[]) =>
      unwrap(api.PUT("/v1/integrations/google/calendars", { body: { ids } })),
    syncNow: () => unwrap(api.POST("/v1/integrations/sync")),

    // ---- files
    files: (query: paths["/v1/files"]["get"]["parameters"]["query"] = {}) =>
      unwrap(api.GET("/v1/files", { params: { query } })),
    file: (file_id: string) =>
      unwrap(api.GET("/v1/files/{file_id}", { params: { path: { file_id } } })),
    fileText: (file_id: string) =>
      unwrap(api.GET("/v1/files/{file_id}/text", { params: { path: { file_id } } })),
    fileContent: (file_id: string): Promise<Blob> =>
      unwrap(
        api.GET("/v1/files/{file_id}/content", {
          params: { path: { file_id } },
          parseAs: "blob",
        }),
      ) as Promise<Blob>,
    /** `glance`: a look at the screen or through the camera, which isn't kept. */
    addFile: (file: Blob, name: string, options: Omit<NewFile, "file"> = {}, key = newId()) =>
      unwrap(
        api.POST("/v1/files", {
          params: { header: { "idempotency-key": key } },
          body: { file: "", private: false, glance: false, ...options },
          bodySerializer: () => {
            const form = new FormData();
            form.append("file", file, name);
            for (const [field, value] of Object.entries(options))
              if (value != null) form.append(field, String(value));
            return form;
          },
        }),
      ),
    updateFile: (file_id: string, body: Partial<S["FilePatch"]>) =>
      unwrap(
        api.PATCH("/v1/files/{file_id}", {
          params: { path: { file_id } },
          body: body as S["FilePatch"],
        }),
      ),
    deleteFile: (file_id: string) =>
      unwrap(api.DELETE("/v1/files/{file_id}", { params: { path: { file_id } } })),

    // ---- tools, and who may use them
    tools: () => unwrap(api.GET("/v1/tools")),
    setTool: (name: string, level: ToolLevel) =>
      unwrap(api.PUT("/v1/tools/{name}", { params: { path: { name } }, body: { level } })),
    actions: () => unwrap(api.GET("/v1/actions")),

    // ---- work she does alone
    works: () => unwrap(api.GET("/v1/work")),
    work: (work_id: string) =>
      unwrap(api.GET("/v1/work/{work_id}", { params: { path: { work_id } } })),
    createWork: (body: S["WorkIn"], key = newId()) =>
      unwrap(api.POST("/v1/work", { params: { header: { "idempotency-key": key } }, body })),
    updateWork: (work_id: string, body: S["WorkPatch"]) =>
      unwrap(api.PATCH("/v1/work/{work_id}", { params: { path: { work_id } }, body })),
    pauseWork: (work_id: string) =>
      unwrap(api.POST("/v1/work/{work_id}/pause", { params: { path: { work_id } } })),
    resumeWork: (work_id: string) =>
      unwrap(api.POST("/v1/work/{work_id}/resume", { params: { path: { work_id } } })),
    cancelWork: (work_id: string) =>
      unwrap(api.POST("/v1/work/{work_id}/cancel", { params: { path: { work_id } } })),
    runWork: (work_id: string) =>
      unwrap(api.POST("/v1/work/{work_id}/run", { params: { path: { work_id } } })),
    hookFor: (work_id: string) =>
      unwrap(api.POST("/v1/work/{work_id}/hook", { params: { path: { work_id } } })),
    skills: () => unwrap(api.GET("/v1/skills")),
    addSkill: (text: string) => unwrap(api.POST("/v1/skills", { body: { text } })),
    updateSkill: (slug: string, text: string) =>
      unwrap(api.PUT("/v1/skills/{slug}", { params: { path: { slug } }, body: { text } })),
    switchSkill: (slug: string, enabled: boolean) =>
      unwrap(api.PATCH("/v1/skills/{slug}", { params: { path: { slug } }, body: { enabled } })),
    removeSkill: (slug: string) =>
      unwrap(api.DELETE("/v1/skills/{slug}", { params: { path: { slug } } })),

    servers: () => unwrap(api.GET("/v1/mcp-servers")),
    addServer: (body: S["McpServerIn"]) => unwrap(api.POST("/v1/mcp-servers", { body })),
    checkServer: (server_id: string) =>
      unwrap(api.POST("/v1/mcp-servers/{server_id}/check", { params: { path: { server_id } } })),
    removeServer: (server_id: string) =>
      unwrap(api.DELETE("/v1/mcp-servers/{server_id}", { params: { path: { server_id } } })),
  };
}

export type Calls = ReturnType<typeof createCalls>;

/** Every page of something. Bounded, so a surprise can't loop forever. */
export async function everything<T>(
  page: (cursor?: string) => Promise<{ items: T[]; next_cursor?: string | null }>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 20; i += 1) {
    const next = await page(cursor);
    all.push(...next.items);
    if (!next.next_cursor) break;
    cursor = next.next_cursor;
  }
  return all;
}
