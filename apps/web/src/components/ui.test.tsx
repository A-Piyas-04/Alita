import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Dialog, Field, Input, Switch } from "./ui";

describe("controls", () => {
  it("ties a field to its label and its error", () => {
    render(
      <Field label="Email" error="That isn't an email.">
        {(p) => <Input {...p} />}
      </Field>,
    );
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("That isn't an email.");
  });
  it("reports the new state of a switch", async () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Read aloud" />);
    await userEvent.click(screen.getByRole("switch", { name: "Read aloud" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
  it("closes a dialog from its button", async () => {
    const onClose = vi.fn();
    render(
      <Dialog title="Edit task" onClose={onClose}>
        text
      </Dialog>,
    );
    expect(screen.getByRole("dialog", { name: "Edit task" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
