import type { Card } from "@alita/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { calls } from "@/lib/data";
import { DialogContext } from "../dialogs/context";
import { ResultCard } from "./card";

jest.mock("@/lib/data", () => ({ calls: { undo: jest.fn(async () => ({})) } }));

const card: Card = {
  type: "task_updated",
  entity_id: "t1",
  title: "Moved “Demo” to Friday",
  detail: "10:00 to 11:00",
  lines: [],
  actions: [],
  undo_activity_id: "a1",
  state: null,
  answer: null,
};
// Cached results would otherwise keep their timers, and the tests, running for minutes.
const client = new QueryClient({
  defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } },
});
async function show(patch: Partial<Card>) {
  const open = jest.fn();
  await render(
    <QueryClientProvider client={client}>
      <DialogContext value={open}>
        <ResultCard card={{ ...card, ...patch }} />
      </DialogContext>
    </QueryClientProvider>,
  );
  return open;
}

test("shows what happened, and undoes it", async () => {
  await show({});
  expect(screen.getByText("Moved “Demo” to Friday")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Undo" }));
  expect(calls.undo).toHaveBeenCalledWith("a1");
});

test("something that needs a yes opens the whole thing first", async () => {
  const open = await show({
    actions: [{ kind: "review", label: "Review", target: "ap1" }],
    undo_activity_id: null,
  });
  await fireEvent.press(screen.getByRole("button", { name: "Review" }));
  expect(open).toHaveBeenCalledWith({ kind: "approval", id: "ap1" });
});

test("what's already settled offers nothing more", async () => {
  await show({ state: "undone" });
  expect(screen.getByText("Undone")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
