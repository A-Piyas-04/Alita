import {
  type Attached,
  FILES_PER_MESSAGE,
  FILE_BYTES,
  type FileItem,
  messageOf,
} from "@alita/api-client";
import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { launchCameraAsync, requestCameraPermissionsAsync } from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { useCallback, useState } from "react";
import { useToast } from "@/components/toast";
import { calls, useRefresh } from "./data";
import { createStored } from "./stored";

/** What waits in the box to go with the next message, per thread. The files are already up. */
export const attached = createStored<Record<string, Attached[]>>("attached", {});
const NONE: Attached[] = [];
export const useAttached = (thread: string) => attached.useValue()[thread] ?? NONE;
export const setAttached = (thread: string, files: Attached[]) =>
  attached.write({ ...attached.read(), [thread]: files });

/** Something on this phone, not read yet. */
interface Picked {
  uri: string;
  name: string;
  type: string;
}

/** What Expo's fetch wants of a file: a name, a type and its bytes. */
function body({ uri, name, type }: Picked): Blob {
  const file = new File(uri);
  if (file.size > FILE_BYTES) throw new Error("large");
  return { name, type, size: file.size, bytes: () => file.bytes() } as unknown as Blob;
}

async function pickFiles(): Promise<Picked[]> {
  const { assets } = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
  return (assets ?? []).map((a) => ({
    uri: a.uri,
    name: a.name,
    type: a.mimeType ?? "application/octet-stream",
  }));
}
export const NO_CAMERA = "I need the camera for that. Allow it in your phone's settings.";
async function takePicture(): Promise<Picked[]> {
  if (!(await requestCameraPermissionsAsync()).granted) throw new Error(NO_CAMERA);
  const { assets } = await launchCameraAsync({ quality: 0.7, exif: false });
  return (assets ?? []).map((a) => ({
    uri: a.uri,
    name: a.fileName ?? "Picture.jpg",
    type: a.mimeType ?? "image/jpeg",
  }));
}

/** Hands files to the server. The ones that can't go are named, the others go. */
export function useUpload(onDone?: (file: FileItem) => void) {
  const toast = useToast();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(0);
  const add = useCallback(
    async (pick: () => Promise<Picked[]>) => {
      let files: Picked[];
      try {
        files = await pick();
      } catch (error) {
        const text =
          error instanceof Error && error.message === NO_CAMERA
            ? NO_CAMERA
            : "Your phone didn't give me that.";
        return toast({ text, bad: true });
      }
      setBusy((n) => n + files.length);
      for (const file of files) {
        try {
          const sent = await calls.addFile(body(file), file.name);
          onDone?.(sent);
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
      if (files.length) void refresh("files");
    },
    [onDone, refresh, toast],
  );
  return {
    busy,
    files: useCallback(() => void add(pickFiles), [add]),
    camera: useCallback(() => void add(takePicture), [add]),
  };
}

export function useAttach(thread: string) {
  const keep = useCallback(
    ({ id, name, kind }: FileItem) => {
      const now = attached.read()[thread] ?? [];
      setAttached(
        thread,
        [...now.filter((x) => x.id !== id), { id, name, kind }].slice(-FILES_PER_MESSAGE),
      );
    },
    [thread],
  );
  return useUpload(keep);
}

const readable = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("unreadable"));
    reader.readAsDataURL(blob);
  });
/** The content as something a picture can show. */
export const dataUrl = async (id: string) => readable(await calls.fileContent(id));

/** Android has no download folder for apps, so it goes wherever the user sends it. */
export async function shareFile({ id, name }: Pick<FileItem, "id" | "name">) {
  const url = await dataUrl(id);
  const file = new File(Paths.cache, name.replace(/[\\/:*?"<>|]/g, "_"));
  file.create({ overwrite: true });
  file.write(url.slice(url.indexOf(",") + 1), { encoding: "base64" });
  try {
    await Sharing.shareAsync(file.uri, { dialogTitle: name });
  } finally {
    file.delete();
  }
}
