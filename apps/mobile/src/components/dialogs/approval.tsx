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
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Linking, Share, View } from "react-native";
import { TRUST, calls, useAction, useRefresh, useTz } from "@/lib/data";
import { radius, useColors } from "@/lib/theme";
import { MomentInput, Select } from "../form";
import { Lines } from "../lines";
import { Sheet } from "../sheet";
import { Show } from "../show";
import { T } from "../text";
import { useToast } from "../toast";
import { Button, Field, Input, Stack, Wrap } from "../ui";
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
    <Sheet title={approval.data?.title ?? "Your call"} onClose={onClose}>
      <Show query={approval}>
        {(a) =>
          a.status === "pending" ? (
            <Decide key={a.id} approval={a} onClose={onClose} />
          ) : (
            <Over approval={a} />
          )
        }
      </Show>
    </Sheet>
  );
}

const OVER: Partial<Record<Approval["status"], string>> = {
  approved: "You said yes to this.",
  executed: "You said yes, and it's done.",
  rejected: "You said no, so nothing changed.",
  expired: "This is out of date, so I let it go.",
  failed: "It couldn't be done.",
};

function Over({ approval: a }: { approval: Approval }) {
  const open = useDialog();
  return (
    <Stack style={{ alignItems: "flex-start" }}>
      <T>{(a.result?.message as string | undefined) ?? OVER[a.status]}</T>
      <Lines lines={a.lines} />
      {a.draft?.status === "approved" && (
        <Button onPress={() => open({ kind: "send", draft: a.draft! })}>Open the message</Button>
      )}
    </Stack>
  );
}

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
    onSuccess: (out) => {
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
  const { draft } = approval;
  return (
    <Stack gap={20}>
      <T tone="muted">
        {approval.rationale}{" "}
        <T tone="faint" num>
          Asked {ago(approval.created_at)}.
        </T>
      </T>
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
      {draft?.channel === "email" && (
        <Field label="Subject">
          <Input
            accessibilityLabel="Subject"
            value={form.subject ?? ""}
            onChangeText={(subject) => setForm({ ...form, subject })}
          />
        </Field>
      )}
      {draft && (
        <Field label="Message" hint="I never send anything. You do, after you've approved it.">
          <Input
            long
            accessibilityLabel="Message"
            value={form.body ?? ""}
            onChangeText={(body) => setForm({ ...form, body })}
          />
        </Field>
      )}
      {words !== undefined && (
        <Field label="Text" hint="Change it if you like. It goes out the way it stands here.">
          <Input
            long
            accessibilityLabel="Text"
            value={form.body ?? ""}
            onChangeText={(body) => setForm({ ...form, body })}
          />
        </Field>
      )}
      <Wrap>
        <Button
          look="accent"
          disabled={(Boolean(draft) || words !== undefined) && !form.body?.trim()}
          busy={yes.isPending}
          onPress={() => yes.mutate()}
        >
          {yesLabel(approval)}
        </Button>
        <Button busy={no.isPending} onPress={() => no.mutate()}>
          No, leave it
        </Button>
      </Wrap>
    </Stack>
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
  const c = useColors();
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
  const name = CHANNELS.find((x) => x.value === channel)?.label;
  const openApp = () =>
    Linking.openURL(link!).catch(() =>
      toast({ text: `I couldn't open ${name}. Copy the message instead.`, bad: true }),
    );
  const copy = async () => {
    await Clipboard.setStringAsync(draft.body);
    toast({ text: "Copied." });
  };
  return (
    <Sheet title={`Message to ${draft.recipient ?? "them"}`} onClose={onClose}>
      <Stack gap={20}>
        <T tone="muted">It’s ready. Send it yourself, then tell me you did.</T>
        <View
          style={{
            backgroundColor: c.surfaceRaised,
            borderRadius: radius.control,
            padding: 16,
            gap: 8,
          }}
        >
          {draft.subject && <T weight="500">{draft.subject}</T>}
          <T selectable>{draft.body}</T>
        </View>
        <Select label="Send it with" value={channel} onChange={setChannel} options={CHANNELS} />
        <Wrap>
          {link && channel !== "other" && (
            <Button look="primary" onPress={() => void openApp()}>{`Open ${name}`}</Button>
          )}
          <Button onPress={() => void copy()}>Copy</Button>
          <Button
            onPress={() =>
              void Share.share({ message: draft.body, title: draft.subject ?? undefined })
            }
          >
            Share
          </Button>
        </Wrap>
        <Wrap style={{ borderTopWidth: 1, borderColor: c.border, paddingTop: 20 }}>
          <Button look="primary" busy={sent.isPending} onPress={() => sent.mutate()}>
            I sent it
          </Button>
          <Button look="danger" busy={drop.isPending} onPress={() => drop.mutate()}>
            Throw it away
          </Button>
        </Wrap>
      </Stack>
    </Sheet>
  );
}
