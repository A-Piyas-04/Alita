"use client";

import {
  type Approval,
  type ApprovalEdit,
  type Draft,
  ago,
  changed,
  keys,
  messageOf,
  sendLink,
  yesLabel,
} from "@alita/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { TRUST, calls, useAction, useRefresh, useTz } from "@/lib/data";
import { Actions, MomentInput } from "../form";
import { Lines } from "../lines";
import { Show } from "../show";
import { useToast } from "../toast";
import { Button, Dialog, Field, Input, Select, Textarea } from "../ui";
import { useDialog } from "./context";

const AFTER = [
  ...TRUST,
  "tasks",
  "planner",
  "commitments",
  "life",
  "memories",
  "messages",
  "actions",
  "files",
] as const;

export function ApprovalDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const approval = useQuery({
    queryKey: [...keys.approvals, id],
    queryFn: () => calls.approval(id),
  });
  return (
    <Dialog title={approval.data?.title ?? "Your call"} onClose={onClose}>
      <Show query={approval}>{(a) => <Decide key={a.id} approval={a} onClose={onClose} />}</Show>
    </Dialog>
  );
}

const OVER: Partial<Record<Approval["status"], string>> = {
  approved: "You said yes to this.",
  executed: "You said yes, and it's done.",
  rejected: "You said no, so nothing changed.",
  expired: "This is out of date, so I let it go.",
  failed: "It couldn't be done.",
};

function Decide({ approval, onClose }: { approval: Approval; onClose: () => void }) {
  const tz = useTz();
  const toast = useToast();
  const open = useDialog();
  const refresh = useRefresh();
  const offered = (approval.payload.proposed_due_at as string | undefined) ?? null;
  // What a tool will write somewhere, for them to change before it does.
  const words = (approval.payload.args as { body?: string } | undefined)?.body;
  const start: ApprovalEdit = {
    subject: approval.draft?.subject,
    body: approval.draft?.body ?? words,
    proposed_due_at: offered,
  };
  const [form, setForm] = useState(start);
  const edits = changed(start, form);

  const yes = useMutation({
    mutationFn: () => calls.approve(approval.id, Object.keys(edits).length ? edits : undefined),
    onSuccess: async (out) => {
      void refresh(...AFTER, "activity");
      if (out.replaced_by) {
        toast({ text: out.message });
        open({ kind: "approval", id: out.replaced_by });
      } else if (out.approval.status === "failed") {
        toast({ text: out.message, bad: true });
        onClose();
      } else if (out.approval.draft) open({ kind: "send", draft: out.approval.draft });
      else {
        toast({ text: out.message, undo: out.activity_id });
        onClose();
      }
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
  const no = useAction(() => calls.reject(approval.id), {
    refresh: AFTER,
    say: "All right, I'll leave it.",
    onDone: onClose,
  });

  if (approval.status !== "pending")
    return (
      <div className="space-y-4">
        <p>{(approval.result?.message as string | undefined) ?? OVER[approval.status]}</p>
        <Lines lines={approval.lines} />
        {approval.draft?.status === "approved" && (
          <Button onClick={() => open({ kind: "send", draft: approval.draft! })}>
            Open the message
          </Button>
        )}
      </div>
    );
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        yes.mutate();
      }}
    >
      <p className="text-muted">
        {approval.rationale} <span className="text-faint">Asked {ago(approval.created_at)}.</span>
      </p>
      <Lines lines={approval.lines.filter((l) => words === undefined || l.label !== "Body")} />
      {offered && (
        <MomentInput
          label="Offer this date instead"
          dayOnly
          tz={tz}
          value={form.proposed_due_at}
          onChange={(v) => setForm({ ...form, proposed_due_at: v ?? offered })}
          hint={
            edits.proposed_due_at ? "Change the date in the message too, so they match." : undefined
          }
        />
      )}
      {approval.draft && (
        <>
          {approval.draft.channel === "email" && (
            <Field label="Subject">
              {(p) => (
                <Input
                  {...p}
                  value={form.subject ?? ""}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                />
              )}
            </Field>
          )}
          <Field label="Message" hint="I never send anything. You do, after you've approved it.">
            {(p) => (
              <Textarea
                {...p}
                rows={6}
                required
                value={form.body ?? ""}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
              />
            )}
          </Field>
        </>
      )}
      {words !== undefined && (
        <Field label="Text" hint="Change it if you like. It goes out the way it stands here.">
          {(p) => (
            <Textarea
              {...p}
              rows={8}
              required
              value={form.body ?? ""}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
          )}
        </Field>
      )}
      <Actions>
        <Button type="submit" look="accent" busy={yes.isPending}>
          {yesLabel(approval)}
        </Button>
        <Button busy={no.isPending} onClick={() => no.mutate()}>
          No, leave it
        </Button>
      </Actions>
    </form>
  );
}

const CHANNELS = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "Email" },
  { value: "sms", label: "Text message" },
  { value: "other", label: "Something else" },
] as const;

/** The message is approved. Sending it is always the user's own act. */
export function SendDialog({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const toast = useToast();
  const [channel, setChannel] = useState(draft.channel);
  const link = sendLink({ ...draft, channel });
  const sent = useAction(() => calls.draftSent(draft.id), {
    refresh: [...TRUST, "life", "commitments"],
    say: "Noted. I'll keep an eye on the answer.",
    onDone: onClose,
  });
  const drop = useAction(() => calls.updateDraft(draft.id, { status: "discarded" }), {
    refresh: TRUST,
    say: "Thrown away.",
    onDone: onClose,
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(draft.body);
      toast({ text: "Copied." });
    } catch {
      toast({ text: "Your browser didn't let me copy. Select the text instead.", bad: true });
    }
  };
  const [canShare] = useState(() => typeof navigator !== "undefined" && "share" in navigator);
  const name = CHANNELS.find((c) => c.value === channel)?.label;
  return (
    <Dialog title={`Message to ${draft.recipient ?? "them"}`} onClose={onClose}>
      <div className="space-y-5">
        <p className="text-muted">It&apos;s ready. Send it yourself, then tell me you did.</p>
        <blockquote className="rounded-control bg-raised p-4 whitespace-pre-wrap">
          {draft.subject && <p className="mb-2 font-medium">{draft.subject}</p>}
          {draft.body}
        </blockquote>
        <Field label="Send it with">
          {(p) => (
            <Select
              {...p}
              value={channel}
              onChange={(e) => setChannel(e.target.value as Draft["channel"])}
            >
              {CHANNELS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Actions>
          {link && channel !== "other" && (
            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-12 items-center rounded-control bg-ink px-5 text-label font-medium text-bg hover:opacity-90"
            >
              Open {name}
            </a>
          )}
          <Button onClick={() => void copy()}>Copy</Button>
          {canShare && (
            <Button
              onClick={() =>
                void navigator
                  .share({ title: draft.subject ?? undefined, text: draft.body })
                  .catch(() => undefined)
              }
            >
              Share
            </Button>
          )}
        </Actions>
        <div className="flex flex-wrap gap-2 border-t border-line pt-5">
          <Button look="primary" busy={sent.isPending} onClick={() => sent.mutate()}>
            I sent it
          </Button>
          <Button look="danger" busy={drop.isPending} onClick={() => drop.mutate()}>
            Throw it away
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
