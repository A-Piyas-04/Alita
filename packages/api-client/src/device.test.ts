import { expect, test, vi } from "vitest";
import { deviceWorker } from "./device";

const job = (id: string, tool = "device.open_app") => ({ id, tool, args: { app: id } });
function made(rounds: ReturnType<typeof job>[][], perform = vi.fn()) {
  const calls = {
    showUp: vi.fn(async () => ({}) as never),
    takeJobs: vi.fn(async () => rounds.shift() ?? []),
    reportJob: vi.fn(async () => ({}) as never),
  };
  const side = {
    id: () => "d1",
    about: async () => ({ platform: "web" as const, name: "Here", can: [], offers: {} }) as never,
    perform,
  };
  return { calls, ...deviceWorker(calls, side) };
}

test("does each thing once, in order, and says how it went", async () => {
  const perform = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, words: "Opened a" })
    .mockRejectedValueOnce(new Error("secret path"))
    .mockResolvedValueOnce({ ok: true, words: " " });
  const { calls, work } = made([[job("a"), job("b"), job("c")]], perform);
  await work();
  expect(calls.reportJob.mock.calls).toEqual([
    ["d1", { id: "a", ok: true, words: "Opened a" }],
    ["d1", { id: "b", ok: false, words: "That didn't work on this device." }],
    ["d1", { id: "c", ok: true, words: "Done" }],
  ]);
});

test("what arrives while it is busy is done right after, not at the same time", async () => {
  let going = 0;
  let most = 0;
  const perform = vi.fn(async () => {
    most = Math.max(most, ++going);
    await new Promise((r) => setTimeout(r, 5));
    going -= 1;
    return { ok: true, words: "x" };
  });
  const { calls, work } = made([[job("a")], [job("b")]], perform);
  await Promise.all([work(), new Promise((r) => setTimeout(r, 2)).then(work)]);
  expect(perform).toHaveBeenCalledTimes(2);
  expect(most).toBe(1);
  expect(calls.takeJobs).toHaveBeenCalledTimes(2);
});
