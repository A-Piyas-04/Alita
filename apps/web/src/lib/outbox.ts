"use client";

import { type Waiting, createOutbox } from "@alita/api-client";
import { createStored } from "./browser";
import { calls } from "./data";

export type { Waiting };

export const outbox = createStored<Waiting[]>("alita-outbox", []);
export const { put, deliver, forget } = createOutbox(outbox, (body) => calls.send(body));
