import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepLooking } from "./outbox";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("looks again soon after coming back online, then every half minute, until told to stop", async () => {
  const run = vi.fn(async () => Promise.reject(new Error("not really online yet")));
  const stop = keepLooking(run);
  const after = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    return run.mock.calls.length;
  };
  expect(await after(0)).toBe(1);
  expect(await after(1_000)).toBe(2);
  expect(await after(3_000)).toBe(3);
  expect(await after(10_000)).toBe(4);
  expect(await after(60_000)).toBe(6);
  stop();
  expect(await after(120_000)).toBe(6);
});

it("waits for one look to finish before the next", async () => {
  let finish = () => undefined as void;
  const run = vi.fn(() => new Promise<void>((done) => (finish = done)));
  const stop = keepLooking(run);
  await vi.advanceTimersByTimeAsync(90_000);
  expect(run).toHaveBeenCalledTimes(1);
  finish();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(run).toHaveBeenCalledTimes(2);
  stop();
});
