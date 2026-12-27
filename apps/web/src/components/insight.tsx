"use client";

import { type Insight, messageOf } from "@alita/api-client";
import { useMutation } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAsk, useShowRecovery } from "@/lib/ask";
import { PLAN, TRUST, calls, useAction, useRefresh } from "@/lib/data";
import { useToast } from "./toast";
import { Button, IconButton, cx } from "./ui";

const AFTER = [...PLAN, ...TRUST, "insights", "life", "activity"] as const;

/** Something ALITA noticed, with what can be done about it right here. */
export function InsightRow({ insight, lead }: { insight: Insight; lead?: boolean }) {
  const router = useRouter();
  const ask = useAsk();
  const toast = useToast();
  const refresh = useRefresh();
  const show = useShowRecovery();
  const act = useMutation({
    mutationFn: (action: string) => calls.act(insight.id, action),
    onSuccess: (out) => {
      void refresh(...AFTER);
      if (out.route) router.push(out.route);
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
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <p className={cx("font-medium", insight.severity === "urgent" && "text-warning")}>
          {insight.title}
        </p>
        <p className="mt-0.5 text-label text-muted">{insight.body}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {insight.actions.map((a, i) => (
            <Button
              key={a.kind}
              small
              look={lead && i === 0 ? "primary" : "quiet"}
              busy={act.isPending && act.variables === a.kind}
              onClick={() => act.mutate(a.kind)}
            >
              {a.label}
            </Button>
          ))}
          <Button small look="bare" busy={later.isPending} onClick={() => later.mutate()}>
            Not now
          </Button>
        </div>
      </div>
      <IconButton
        label={`Dismiss: ${insight.title}`}
        disabled={dismiss.isPending}
        onClick={() => dismiss.mutate()}
      >
        <X size={16} aria-hidden />
      </IconButton>
    </div>
  );
}
