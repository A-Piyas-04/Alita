import { type Waiting, createOutbox, isRefusal, newId, streamOrSend } from "@alita/api-client";
import { stream } from "./api";
import { calls } from "./data";
import { createStored } from "./stored";

export type { Waiting };

export const outbox = createStored<Waiting[]>("outbox", []);
export const { put, deliver, forget, attach } = createOutbox(
  outbox,
  streamOrSend(stream, (body) => calls.send(body)),
);

/** Tasks added without a connection. The id is the request's key, so one can't be added twice. */
export interface NewTask {
  id: string;
  title: string;
}
export const newTasks = createStored<NewTask[]>("tasks-waiting", []);
const forgetTask = (id: string) => newTasks.write(newTasks.read().filter((t) => t.id !== id));

/** True when the server has it, false when it waits here. A refusal is the caller's to show. */
export async function addTask(title: string, id = newId()): Promise<boolean> {
  if (!newTasks.read().some((t) => t.id === id))
    newTasks.write([...newTasks.read(), { id, title }]);
  try {
    await calls.createTask({ title }, id);
    forgetTask(id);
    return true;
  } catch (error) {
    if (!isRefusal(error)) return false;
    forgetTask(id);
    throw error;
  }
}

let flushing = false;
/** Everything that's waiting, in the order it was written. Stops at the first that can't go yet. */
export async function flushTasks() {
  const out = { sent: 0, refused: [] as string[] };
  if (flushing) return out;
  flushing = true;
  try {
    for (const t of newTasks.read()) {
      try {
        if (!(await addTask(t.title, t.id))) break;
        out.sent += 1;
      } catch {
        out.refused.push(t.title);
      }
    }
  } finally {
    flushing = false;
  }
  return out;
}
