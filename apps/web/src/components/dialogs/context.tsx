"use client";

import type { Open } from "@alita/api-client";
import { createContext, use } from "react";

export type { Open };

export const DialogContext = createContext<(open: Open | null) => void>(() => undefined);
export const useDialog = () => use(DialogContext);
