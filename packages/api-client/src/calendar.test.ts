import { describe, expect, it } from "vitest";
import { type Item, hhmm, layoutDay, snap, within } from "./calendar";
import { byUrgency, changed, freeText } from "./words";
import type { Task } from "./types";

const TZ = "Asia/Dhaka";
const at = (day: number, hour: number, minute = 0) =>
  new Date(Date.UTC(2027, 0, day, hour - 6, minute)).toISOString();
const item = (id: string, from: string, to: string) =>
  ({ kind: "block", id, title: id, from, to }) as unknown as Item;

describe("the day grid", () => {
  it("gives overlapping things a column each, and touching ones the full width", () => {
    const placed = layoutDay(
      [
        item("a", at(11, 9), at(11, 11)),
        item("b", at(11, 10), at(11, 12)),
        item("c", at(11, 11), at(11, 12)),
        item("d", at(11, 12), at(11, 13)),
      ],
      "2027-01-11",
      TZ,
    );
    const by = Object.fromEntries(placed.map((p) => [p.item.id, [p.column, p.columns]]));
    expect(by).toEqual({ a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 1] });
  });

  it("splits what crosses midnight", () => {
    const [from, to] = [at(11, 23), at(12, 1)];
    expect(within("2027-01-11", from, to, TZ)).toEqual({ top: 23 * 60, end: 1440 });
    expect(within("2027-01-12", from, to, TZ)).toEqual({ top: 0, end: 60 });
    expect(within("2027-01-13", from, to, TZ)).toBeNull();
    expect(within("2027-01-12", at(11, 22), at(12, 0), TZ)).toBeNull();
  });

  it("snaps to a quarter and stays inside the day", () => {
    expect(snap(67)).toBe(60);
    expect(snap(68)).toBe(75);
    expect(snap(-20)).toBe(0);
    expect(snap(1439, 60)).toBe(1380);
    expect(hhmm(605)).toBe("10:05");
  });
});

describe("words and forms", () => {
  it("sends only what changed", () => {
    expect(
      changed<{ a: number; b?: null; c: number[] }>({ a: 1, b: null, c: [1] }, { a: 1, c: [1, 2] }),
    ).toEqual({
      c: [1, 2],
    });
    expect(changed<{ a: string | null }>({ a: "x" }, { a: null })).toEqual({ a: null });
  });

  it("puts risk first, then the nearest deadline, then weight", () => {
    const t = (id: string, extra: Partial<Task>) =>
      ({ id, importance: 3, status: "todo", at_risk: false, due_at: null, ...extra }) as Task;
    const list = [
      t("none", {}),
      t("heavy", { importance: 5 }),
      t("soon", { due_at: at(11, 9) }),
      t("risk", { due_at: at(20, 9), at_risk: true }),
    ];
    expect(list.sort(byUrgency).map((x) => x.id)).toEqual(["risk", "soon", "heavy", "none"]);
  });
});

describe("capacity in words", () => {
  it("rounds to the half hour", () => {
    expect(freeText({ open: 169, usable: 744 })).toBe("3 h free of 12.5 h");
    expect(freeText({ open: 20, usable: 60 })).toBe("30 min free of 1 h");
    expect(freeText({ open: 0, usable: 300 })).toBe("0 min free of 5 h");
    expect(freeText({ open: 0, usable: 0 })).toBe("No work time");
  });
});
