import { type Insight, messageOf } from "@alita/api-client";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { Ellipsis } from "@/components/icons";
import { ask, useShowRecovery } from "@/lib/ask";
import { PLAN, TRUST, calls, useAction, useRefresh } from "@/lib/data";
import { follow } from "@/lib/link";
import { T } from "./text";
import { useToast } from "./toast";
import { Sheet } from "./sheet";
import { Button, IconButton, RowButton, Wrap } from "./ui";

const AFTER = [...PLAN, ...TRUST, "insights", "life", "activity"] as const;

/** Something ALITA noticed, with what can be done about it right here. */
export function InsightRow({ insight, lead }: { insight: Insight; lead?: boolean }) {
  const toast = useToast();
  const refresh = useRefresh();
  const show = useShowRecovery();
  const act = useMutation({
    mutationFn: (action: string) => calls.act(insight.id, action),
    onSuccess: (out) => {
      void refresh(...AFTER);
      if (out.route) follow(out.route);
      else if (out.prompt) ask(out.prompt);
      else if (out.proposal || out.approval_id)
        show({
          message: out.message,
          proposal: out.proposal ?? null,
          approval_id: out.approval_id ?? null,
        });
      else toast({ text: out.message });
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
  const later = useAction(() => calls.snooze(insight.id), {
    refresh: AFTER,
    say: "I'll bring it up again later.",
  });
  const dismiss = useAction(() => calls.dismiss(insight.id), { refresh: AFTER });
  // Two ways to say no, rarely wanted, so they wait behind one button.
  const [saying, setSaying] = useState(false);
  const no = (label: string, hint: string, run: () => void) => (
    <RowButton
      onPress={() => {
        setSaying(false);
        run();
      }}
    >
      <T weight="500">{label}</T>
      <T size="label" tone="muted">
        {hint}
      </T>
    </RowButton>
  );
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T weight="500" tone={insight.severity === "urgent" ? "warning" : "text"}>
            {insight.title}
          </T>
          <T size="label" tone="muted" num>
            {insight.body}
          </T>
        </View>
        <View style={{ marginTop: -10, marginRight: -10 }}>
          <IconButton
            icon={Ellipsis}
            size={18}
            label={`Not now: ${insight.title}`}
            disabled={later.isPending || dismiss.isPending}
            onPress={() => setSaying(true)}
          />
        </View>
      </View>
      <Wrap>
        {insight.actions.map((a, i) => (
          <Button
            key={a.kind}
            small
            look={lead && i === 0 ? "primary" : "quiet"}
            busy={act.isPending && act.variables === a.kind}
            onPress={() => act.mutate(a.kind)}
          >
            {a.label}
          </Button>
        ))}
      </Wrap>
      {saying && (
        <Sheet title="Not now?" onClose={() => setSaying(false)}>
          {no("Not now", "I'll bring it up again later", () => later.mutate())}
          {no("Dismiss", "Don't mention it again", () => dismiss.mutate())}
        </Sheet>
      )}
    </View>
  );
}
