import { describe, expect, it } from "vitest";
import {
  type Life,
  type Profile,
  SETTINGS_PARTS,
  insideOf,
  isSettingsPart,
  lifeNow,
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

describe("settings by subject", () => {
  const me = {
    work_start: "09:00:00",
    work_end: "17:30:00",
    voice_lang: "en-US",
    tts_enabled: true,
    briefing_time: "08:15:00",
    quiet_start: "22:00:00",
    autonomy: { move_flexible_blocks: "auto" },
  } as unknown as Profile;
  const says = (id: string) => SETTINGS_PARTS.find((p) => p.id === id)!.now(me);
  it("says where each stands, so most visits end at the list", () => {
    expect(says("profile")).toBe("Work from 9 AM to 5:30 PM");
    expect(says("voice")).toBe("English (US), answers read aloud");
    expect(says("notifications")).toBe("Brief at 8:15 AM, quiet from 10 PM");
    expect(says("autonomy")).toBe("I move flexible work by myself");
  });
  it("knows its own addresses only", () => {
    expect(isSettingsPart("voice")).toBe(true);
    expect(isSettingsPart("nope")).toBe(false);
    expect(isSettingsPart(null)).toBe(false);
  });
});
