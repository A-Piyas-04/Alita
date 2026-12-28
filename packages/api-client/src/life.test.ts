import { describe, expect, it } from "vitest";
import {
  type Life,
  type Profile,
  SETTINGS_PARTS,
  LIFE_FORMS,
  insideOf,
  isSettingsPart,
  lifeNow,
  lifeRow,
  lifeStart,
} from "./index";

const life = {
  areas: [
    { id: "work", name: "Professional", archived_at: null },
    { id: "health", name: "Health", archived_at: null },
    { id: "old", name: "Old", archived_at: "2026-01-01T00:00:00Z" },
  ],
  responsibilities: [{ id: "r1", title: "Intern", area_id: "work", status: "active" }],
  goals: [],
  projects: [
    { id: "p1", title: "Dashboard", area_id: "work", status: "active" },
    { id: "p2", title: "Site", area_id: "work", status: "active" },
    { id: "p3", title: "Left over", area_id: "old", status: "active" },
  ],
  people: [],
  habits: [{ id: "h1", title: "Run", area_id: "health", active: true }],
  decisions: [],
  proposals: [],
} as unknown as Life;

describe("the Life Hub at a glance", () => {
  const now = lifeNow(life);
  it("puts habits first, whatever area they're in", () => {
    expect(now.habits.map((h) => h.name)).toEqual(["Run"]);
  });
  it("shows areas with something in them, and never loses what has no area", () => {
    expect(now.full.map((p) => [p.name, insideOf(p.groups)])).toEqual([
      ["Professional", "1 role, 2 projects"],
      ["Not in an area yet", "1 project"],
    ]);
  });
  it("keeps the rest short, an area with only habits too", () => {
    expect(now.empty.map((a) => a.name)).toEqual(["Health"]);
  });
});

describe("a time in the week", () => {
  const week = {
    responsibilities: [{ id: "r1", title: "Bank" }],
    rhythms: [{ id: "t1", title: "Bank hours", takes: "own", responsibility_id: "r1" }],
  } as unknown as Life;
  it("carries the name of its job into the form", () => {
    expect(lifeRow(week, "rhythms", "t1")).toMatchObject({ title: "Bank hours", role: "Bank" });
    expect(lifeRow(week, "rhythms", "gone")).toBeUndefined();
  });
  it("only asks which job when it is for one", () => {
    const role = LIFE_FORMS.rhythms.fields.find((f) => f.as === "role")!;
    expect(role.as === "role" && role.when(lifeStart("rhythms"))).toBe(true);
    expect(role.as === "role" && role.when({ takes: "none" })).toBe(false);
  });
});

describe("settings by subject", () => {
  const me = {
    sleep_start: "23:30:00",
    sleep_end: "07:00:00",
    follow_up: "close",
    voice_lang: "en-US",
    tts_enabled: true,
    quiet_start: "22:00:00",
    autonomy: { move_flexible_blocks: "auto" },
  } as unknown as Profile;
  const says = (id: string) => SETTINGS_PARTS.find((p) => p.id === id)!.now(me);
  it("says where each stands, so most visits end at the list", () => {
    expect(says("profile")).toBe("Asleep from 11:30 PM to 7 AM");
    expect(says("voice")).toBe("English (US), answers read aloud");
    expect(says("notifications")).toBe("I follow up closely, quiet from 10 PM");
    expect(says("autonomy")).toBe("I move flexible work by myself");
  });
  it("knows its own addresses only", () => {
    expect(isSettingsPart("voice")).toBe(true);
    expect(isSettingsPart("nope")).toBe(false);
    expect(isSettingsPart(null)).toBe(false);
  });
});
