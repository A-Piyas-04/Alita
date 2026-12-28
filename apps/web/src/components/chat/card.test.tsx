import type { Card } from "@alita/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { calls } from "@/lib/data";
import { DialogContext } from "../dialogs/context";
import { ResultCard } from "./card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/data", async (original) => ({
  ...(await original<typeof import("@/lib/data")>()),
  useTz: () => "Asia/Dhaka",
  calls: {
    undo: vi.fn(async () => ({})),
    checkIn: vi.fn(async () => ({ content: "Good.", cards: [] })),
    skipQuestion: vi.fn(async () => ({})),
  },
}));

const open = vi.fn();
const answer = vi.fn();
const card: Card = {
  type: "task_created",
  entity_id: "t1",
  title: "Write the report",
  detail: "due Wednesday",
  lines: [],
  actions: [{ kind: "edit_task", label: "Edit", target: "t1" }],
  undo_activity_id: "a1",
  state: null,
  answer: null,
};
const show = (change: Partial<Card> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DialogContext value={open}>
        <ul>
          <ResultCard card={{ ...card, ...change }} answer={answer} />
        </ul>
      </DialogContext>
    </QueryClientProvider>,
  );
beforeEach(() => {
  open.mockReset();
  answer.mockReset();
});

const act = (kind: string, label: string) => ({ kind, label, target: "x1" });

it("shows what was done, with an edit and a way back", async () => {
  show();
  expect(screen.getByText("Due Wednesday")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(open).toHaveBeenCalledWith({ kind: "task", id: "t1" });
  await userEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(calls.undo).toHaveBeenCalledWith("a1");
});

it("offers nothing once it's undone or decided", () => {
  show({ state: "undone" });
  expect(screen.getByText("Undone")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});

it("lets a question be answered with one tap, or skipped", async () => {
  const actions = [act("answer", "Mornings"), act("answer", "Evenings"), act("skip", "Skip")];
  show({ type: "question", entity_id: "q1", title: "When do you think best?", actions });
  await userEvent.click(screen.getByRole("button", { name: "Evenings" }));
  expect(answer).toHaveBeenCalledWith("q1", "Evenings");
  await userEvent.click(screen.getByRole("button", { name: "Skip" }));
  expect(calls.skipQuestion).toHaveBeenCalledWith("q1");
});

it("shows what was answered instead of asking again", () => {
  show({ type: "question", state: "answered", answer: "Evenings", actions: [] });
  expect(screen.getByText("Answered: Evenings")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});

it("asks how planned work went, with three ways to say it", async () => {
  show({ type: "check_in", entity_id: "b1", title: "Did you get to the report?" });
  for (const name of ["Finished it", "Made progress", "Didn't get to it"])
    expect(screen.getByRole("button", { name })).toBeEnabled();
  await userEvent.click(screen.getByRole("button", { name: "Made progress" }));
  expect(calls.checkIn).toHaveBeenCalledWith("b1", "progress");
});
