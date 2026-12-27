import { ApiError } from "@alita/api-client";
import { calls } from "./data";
import { addTask, flushTasks, newTasks } from "./outbox";

jest.mock("./data", () => ({ calls: { createTask: jest.fn(), send: jest.fn() } }));
const create = jest.mocked(calls.createTask);
const offline = new ApiError("offline", "You're offline.", 0);

beforeEach(() => {
  newTasks.write([]);
  create.mockReset();
});

test("a task added offline waits, and goes once with the id it was given", async () => {
  create.mockRejectedValueOnce(offline);
  expect(await addTask("Buy milk")).toBe(false);
  const [waiting] = newTasks.read();
  expect(waiting).toMatchObject({ title: "Buy milk" });

  create.mockResolvedValueOnce({} as never);
  expect(await flushTasks()).toEqual({ sent: 1, refused: [] });
  expect(create.mock.calls).toEqual([
    [{ title: "Buy milk" }, waiting!.id],
    [{ title: "Buy milk" }, waiting!.id],
  ]);
  expect(newTasks.read()).toEqual([]);
});

test("what the server refuses is dropped and named, and the rest still goes", async () => {
  newTasks.write([
    { id: "a", title: "Too long" },
    { id: "b", title: "Buy milk" },
  ]);
  create
    .mockRejectedValueOnce(new ApiError("invalid", "That's too long.", 422))
    .mockResolvedValueOnce({} as never);
  expect(await flushTasks()).toEqual({ sent: 1, refused: ["Too long"] });
  expect(newTasks.read()).toEqual([]);
});

test("still offline: everything stays, in order", async () => {
  const both = [
    { id: "a", title: "First" },
    { id: "b", title: "Second" },
  ];
  newTasks.write(both);
  create.mockRejectedValue(offline);
  expect(await flushTasks()).toEqual({ sent: 0, refused: [] });
  expect(create).toHaveBeenCalledTimes(1);
  expect(newTasks.read()).toEqual(both);
});
