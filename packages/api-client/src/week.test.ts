import { expect, it } from "vitest";
import { type Rhythm, daysText, rhythmWords, weekOf } from "./index";

const rhythm = (change: Partial<Rhythm>) =>
  ({
    id: "bank",
    title: "Bank",
    takes: "own",
    responsibility_id: "r1",
    days: [1, 2, 3, 4, 7],
    starts: "09:00:00",
    ends: "18:00:00",
    ...change,
  }) as Rhythm;
const me = { sleep_start: "23:30:00", sleep_end: "07:00:00" };

it("says days the way people do, around the end of the week too", () => {
  expect(daysText([1, 2, 3, 4, 5])).toBe("Mon to Fri");
  expect(daysText([7, 1, 2, 3, 4])).toBe("Sun to Thu");
  expect(daysText([5, 1, 3])).toBe("Mon, Wed and Fri");
  expect(daysText([6, 7])).toBe("Sat and Sun");
  expect(daysText([5])).toBe("Fri");
  expect(daysText([1, 2, 3, 4, 5, 6, 7])).toBe("Every day");
});

it("puts every stretch on its days, and carries the night over", () => {
  const bar = rhythm({ id: "bar", title: "Bar", days: [7], starts: "20:00:00", ends: "02:00:00" });
  const week = weekOf([rhythm({}), bar], me);
  const day = (n: number) =>
    week[n - 1]!.stretches.map((s) => `${s.title} ${s.from / 60}-${s.to / 60}`);
  expect(day(2)).toEqual(["Asleep 0-7", "Bank 9-18", "Asleep 23.5-24"]);
  expect(day(7)).toEqual(["Asleep 0-7", "Bank 9-18", "Bar 20-24", "Asleep 23.5-24"]);
  expect(day(1)).toContain("Bar 0-2");
  expect(day(6)).toEqual(["Asleep 0-7", "Asleep 23.5-24"]);
});

it("ends at midnight without leaving anything on the next day", () => {
  const week = weekOf([rhythm({ days: [1], starts: "18:00:00", ends: "00:00:00" })], me);
  expect(week[0]!.stretches.find((s) => s.id === "bank")).toMatchObject({ from: 1080, to: 1440 });
  expect(week[1]!.stretches.some((s) => s.id === "bank")).toBe(false);
});

it("says what a time is for", () => {
  const life = { responsibilities: [{ id: "r1", title: "City Bank" }] } as never;
  expect(rhythmWords(rhythm({}), life)).toEqual({
    when: "Sun to Thu, 9 AM to 6 PM",
    what: "Only for City Bank",
  });
  const free = rhythm({ takes: "none", responsibility_id: null });
  expect(rhythmWords(free, life).what).toMatch(/Kept free/);
  const classes = rhythm({ takes: "none" });
  expect(rhythmWords(classes, life).what).toBe("Busy with City Bank. Nothing is planned here");
  expect(weekOf([classes], me)[0]!.stretches[1]!.purpose).toBe("busy");
});
