import type { Calls } from "./calls";
import type { DeviceHands, DeviceJob } from "./types";

export interface JobDone {
  ok: boolean;
  /** For the person: what happened, or why it didn't. */
  words: string;
}
/** What an app says about the device it runs on, and how it does things there. */
export interface DeviceSide {
  id: () => string;
  about: () => Promise<DeviceHands>;
  perform: (job: Pick<DeviceJob, "tool" | "args">) => Promise<JobDone>;
}
/** What the list of devices says about each. */
export const hasHands = (can: readonly string[]) => {
  const does = can.filter((c) => c !== "device.continue").length;
  if (!can.length) return "I do nothing there.";
  return does ? "I may do things there when you ask." : "I can open a conversation there.";
};
/** Often enough that she knows someone is there, seldom enough not to matter. */
export const SHOWS_UP_EVERY = 5 * 60_000;
const DIDNT = "That didn't work on this device.";

/** Takes what she wants done here, does it in order, and tells how each went. */
export function deviceWorker(
  calls: Pick<Calls, "showUp" | "takeJobs" | "reportJob">,
  side: DeviceSide,
) {
  let busy: Promise<void> | null = null;
  let again = false;
  const round = async () => {
    do {
      again = false;
      for (const job of await calls.takeJobs(side.id())) {
        const { ok, words } = await side
          .perform(job)
          .catch((): JobDone => ({ ok: false, words: DIDNT }));
        await calls.reportJob(side.id(), {
          id: job.id,
          ok,
          words: words.trim().slice(0, 2000) || (ok ? "Done" : DIDNT),
        });
      }
    } while (again);
  };
  return {
    showUp: async () => void (await calls.showUp(side.id(), await side.about())),
    /** Called whenever something may be waiting. One round at a time, and none is missed. */
    work: () => {
      again = true;
      busy ??= round().finally(() => {
        busy = null;
      });
      return busy;
    },
  };
}
