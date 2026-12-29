"use client";

import { type Attached, FILES_PER_MESSAGE, FILE_BYTES, messageOf } from "@alita/api-client";
import { useCallback, useState } from "react";
import { useToast } from "@/components/toast";
import { createStored } from "./browser";
import { calls, useRefresh } from "./data";

/** What waits in the box to go with the next message, per thread. The files are already up. */
export const attached = createStored<Record<string, Attached[]>>("alita-attached", {});
const NONE: Attached[] = [];
export const useAttached = (thread: string) => attached.useValue()[thread] ?? NONE;
export const setAttached = (thread: string, files: Attached[]) =>
  attached.write({ ...attached.read(), [thread]: files });

/** Hands files to the server. The ones that can't go are named, the others go. */
export function useUpload(onDone: (file: Attached) => void) {
  const toast = useToast();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(0);
  const add = useCallback(
    async (files: readonly File[]) => {
      setBusy((n) => n + files.length);
      for (const file of files) {
        try {
          if (file.size > FILE_BYTES) throw new Error("large");
          onDone(await calls.addFile(file, file.name));
        } catch (error) {
          const why =
            error instanceof Error && error.message === "large"
              ? "It's larger than the 4 MB I can take."
              : messageOf(error);
          toast({ text: `${file.name}: ${why}`, bad: true });
        } finally {
          setBusy((n) => n - 1);
        }
      }
      void refresh("files");
    },
    [onDone, refresh, toast],
  );
  return { busy, add };
}

export function useAttach(thread: string) {
  const keep = useCallback(
    (f: Attached) => {
      const now = attached.read()[thread] ?? [];
      setAttached(
        thread,
        [...now.filter((x) => x.id !== f.id), { id: f.id, name: f.name, kind: f.kind }].slice(
          -FILES_PER_MESSAGE,
        ),
      );
    },
    [thread],
  );
  return useUpload(keep);
}
