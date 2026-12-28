import type { Card } from "@alita/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { calls } from "@/lib/data";
import { DialogContext } from "../dialogs/context";
import { ResultCard } from "./card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/data", () => ({ calls: { undo: vi.fn(async () => ({})) } }));

const open = vi.fn();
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
          <ResultCard card={{ ...card, ...change }} />
        </ul>
      </DialogContext>
    </QueryClientProvider>,
  );
beforeEach(() => open.mockReset());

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
