"use client";

import { type Insight, messageOf } from "@alita/api-client";
import { useMutation } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAsk, useShowRecovery } from "@/lib/ask";
import { PLAN, TRUST, calls, useAction, useRefresh } from "@/lib/data";
import { useToast } from "./toast";
import { Button, Menu, cx } from "./ui";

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
    <div>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className={cx("font-medium", insight.severity === "urgent" && "text-warning")}>
            {insight.title}
          </p>
          <p className="mt-0.5 text-label text-muted">{insight.body}</p>
        </div>
        {/* Two ways to say no, rarely wanted, so they wait behind one button. */}
        <Menu
          label={`Not now: ${insight.title}`}
          button={<MoreHorizontal size={18} aria-hidden />}
          className="-mt-2 -mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-control text-faint transition-colors duration-(--motion-fast) hover:bg-raised hover:text-ink pointer-coarse:size-12"
          items={[
            {
              label: "Not now",
              hint: "I'll bring it up again later",
              onSelect: () => later.mutate(),
            },
            { label: "Dismiss", hint: "Don't mention it again", onSelect: () => dismiss.mutate() },
          ]}
        />
      </div>
      {insight.actions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2.5 pb-1">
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
        </div>
      )}
    </div>
  );
}
