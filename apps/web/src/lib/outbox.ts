"use client";

import { type Waiting, createOutbox, streamOrSend } from "@alita/api-client";
import { stream } from "./api";
import { createStored } from "./browser";
import { calls } from "./data";

export type { Waiting };

export const outbox = createStored<Waiting[]>("alita-outbox", []);
export const { put, deliver, forget, attach } = createOutbox(
  outbox,
  streamOrSend(stream, (body) => calls.send(body)),
);
