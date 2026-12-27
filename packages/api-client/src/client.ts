import createClient, { type Client } from "openapi-fetch";
import type { paths } from "./schema";

export type Api = Client<paths>;

/** What went wrong, in words the user can read. `offline` means the server was never reached. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
  ) {
    super(message);
    this.name = "ApiError";
  }
  get offline() {
    return this.code === "offline";
  }
}

export const OFFLINE_MESSAGE = "I can't reach the server. Check your connection and try again.";
export const offlineError = () => new ApiError("offline", OFFLINE_MESSAGE);

export interface ClientOptions {
  baseUrl: string;
  /** A fresh access token, or null when signed out. */
  getToken: () => Promise<string | null>;
  /** The server says this session is over. */
  onSignedOut?: () => void;
  fetch?: (request: Request) => Promise<Response>;
}

export function createApi({ baseUrl, getToken, onSignedOut, fetch: custom }: ClientOptions): Api {
  const send = custom ?? ((request: Request) => fetch(request));
  const client = createClient<paths>({
    baseUrl: baseUrl.replace(/\/+$/, ""),
    fetch: async (request) => {
      const token = await getToken();
      if (token) request.headers.set("Authorization", `Bearer ${token}`);
      let response: Response;
      try {
        response = await send(request);
      } catch (cause) {
        if (cause instanceof Error && cause.name === "AbortError") throw cause;
        throw offlineError();
      }
      if (response.status === 401 && token) onSignedOut?.();
      return response;
    },
  });
  return client;
}

interface Answer<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** The data, or an `ApiError` thrown with the server's own words. */
export async function unwrap<T>(call: Promise<Answer<T>>): Promise<NonNullable<T>> {
  const { data, error, response } = await call;
  if (response.ok) return (data ?? null) as NonNullable<T>;
  const body = (error as { error?: { code?: string; message?: string } } | undefined)?.error;
  throw new ApiError(
    body?.code ?? "internal",
    body?.message ?? "Something went wrong on my side. Try again in a moment.",
    response.status,
  );
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Something went wrong. Try again in a moment.";

/** A random id that works in browsers and React Native alike. */
export function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
