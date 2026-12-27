import { ApiError } from "@alita/api-client";
import { beforeEach, expect, it, vi } from "vitest";
import { calls } from "./data";
import { deliver, forget, outbox, put } from "./outbox";

vi.mock("./data", () => ({ calls: { send: vi.fn() } }));
const send = vi.mocked(calls.send);
const words = {
  thread: "main",
  conversation: null,
  text: "Call the bank",
  voice: true,
  harder: false,
  agent: null,
};

beforeEach(() => {
  outbox.write([]);
  send.mockReset();
});

it("keeps a message until the server has it, and always sends the same id", async () => {
  const message = put(words);
  send.mockRejectedValueOnce(new ApiError("offline", "You're offline.", 0));
  expect(await deliver(message)).toBeNull();
  expect(outbox.read()[0]).toMatchObject({ id: message.id, state: "waiting" });

  send.mockResolvedValueOnce({ conversation_id: "c" } as never);
  expect(await deliver(outbox.read()[0]!)).toEqual({ conversation_id: "c" });
  expect(outbox.read()).toEqual([]);
  const ids = send.mock.calls.map(([body]) => body.client_message_id);
  expect(ids).toEqual([message.id, message.id]);
  expect(send.mock.calls[0]![0].input_mode).toBe("voice");
});

it("doesn't keep trying what the server refused", async () => {
  const message = put(words);
  send.mockRejectedValueOnce(new ApiError("invalid", "That's too long.", 422));
  await deliver(message);
  expect(outbox.read()[0]).toMatchObject({ state: "refused", problem: "That's too long." });
  forget(message.id);
  expect(outbox.read()).toEqual([]);
});

it("treats a server fault as something to try again", async () => {
  const message = put(words);
  send.mockRejectedValueOnce(new ApiError("internal", "Something broke.", 500));
  await deliver(message);
  expect(outbox.read()[0]!.state).toBe("waiting");
});
