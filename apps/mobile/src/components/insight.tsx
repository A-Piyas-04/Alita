import { type Insight, messageOf } from "@alita/api-client";
import { useMutation } from "@tanstack/react-query";
import { X } from "@/components/icons";
import { View } from "react-native";
import { ask, useShowRecovery } from "@/lib/ask";
import { PLAN, TRUST, calls, useAction, useRefresh } from "@/lib/data";
import { follow } from "@/lib/link";
import { T } from "./text";
import { useToast } from "./toast";
import { Button, IconButton, Wrap } from "./ui";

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
            icon={X}
            size={16}
            label={`Dismiss: ${insight.title}`}
            disabled={dismiss.isPending}
            onPress={() => dismiss.mutate()}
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
        <Button small look="bare" busy={later.isPending} onPress={() => later.mutate()}>
          Not now
        </Button>
      </Wrap>
    </View>
  );
}
