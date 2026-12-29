import type { FileItem, FileKind } from "./types";

/** What the server takes in one go. */
export const FILE_BYTES = 4_000_000;
/** The most that goes with one message. */
export const FILES_PER_MESSAGE = 5;
/** What she can read, for the picker. */
export const FILE_TYPES =
  ".pdf,.docx,.xlsx,.csv,.txt,.md,.json,.xml,.yaml,.yml,.html,.py,.js,.ts,image/*,audio/*";

export const FILE_KIND: Record<FileKind, string> = {
  pdf: "PDF",
  document: "Document",
  spreadsheet: "Spreadsheet",
  text: "Text",
  image: "Picture",
  audio: "Recording",
};

export function sizeWords(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** Where it came from and whether she knows what is in it. */
export function fileWords(f: Pick<FileItem, "kind" | "size" | "source" | "state">): string {
  const from = f.source === "alita" ? "Made by me" : FILE_KIND[f.kind];
  const read = { waiting: "Reading it now", ready: null, unreadable: "Not read" }[f.state];
  return [from, sizeWords(f.size), read].filter(Boolean).join(", ");
}

/** What to say with a file when nothing was said. A message is never empty. */
export const withFiles = (names: readonly string[]) =>
  names.length === 1 ? `Have a look at ${names[0]}` : "Have a look at these files";
