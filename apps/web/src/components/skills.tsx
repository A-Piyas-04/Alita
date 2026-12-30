"use client";

import { NEW_SKILL, OUTPUTS, type Skill, keys, skillText } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { calls, useAction } from "@/lib/data";
import { More } from "./form";
import { Show } from "./show";
import { Button, Field, Switch, Textarea } from "./ui";

/** How she does certain kinds of work, and room for the ways of the person she works for. */
export function SkillsPart() {
  const list = useQuery({ queryKey: keys.skills, queryFn: calls.skills });
  return (
    <div className="space-y-6">
      <p className="max-w-prose text-label text-muted">
        A skill tells me how a kind of work is done well, and which tools it needs. I use one when
        it fits, or when you choose it. It never lets me do more than you allow.
      </p>
      <Show query={list} lines={5}>
        {(all) => (
          <ul className="grooves">
            {all.map((s) => (
              <One key={s.slug} skill={s} />
            ))}
          </ul>
        )}
      </Show>
      <More label="Teach me one">
        <Editor start={NEW_SKILL} />
      </More>
    </div>
  );
}

function One({ skill: s }: { skill: Skill }) {
  const set = useAction((on: boolean) => calls.switchSkill(s.slug, on), { refresh: ["skills"] });
  const remove = useAction(() => calls.removeSkill(s.slug), {
    refresh: ["skills"],
    say: "Forgotten.",
  });
  const output = OUTPUTS.find((o) => o.value === s.output)!.label.toLowerCase();
  return (
    <li className="py-4 first:pt-0">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium">{s.name}</p>
          <p className="mt-0.5 max-w-prose text-label text-muted">{s.what}</p>
        </div>
        <Switch
          label={s.name}
          checked={set.isPending ? set.variables : s.enabled}
          onChange={(on) => set.mutate(on)}
        />
      </div>
      <More label={s.built_in ? "How I do it" : "Change it"}>
        {s.built_in ? (
          <>
            <p className="text-label text-muted">
              Gives you {output}. Uses {s.tools.join(", ")}.
            </p>
            <p className="mt-3 max-w-prose text-label whitespace-pre-wrap">{s.instructions}</p>
          </>
        ) : (
          <>
            <Editor start={skillText(s)} slug={s.slug} />
            <Button
              small
              look="danger"
              className="mt-3"
              busy={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Forget it
            </Button>
          </>
        )}
      </More>
    </li>
  );
}

function Editor({ start, slug }: { start: string; slug?: string }) {
  const [text, setText] = useState(start);
  const save = useAction(() => (slug ? calls.updateSkill(slug, text) : calls.addSkill(text)), {
    refresh: ["skills"],
    say: (s) => `I know how to do “${s.name}” now.`,
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field
        label="The skill"
        hint="Name, description and tools at the top, then the steps in your own words. A SKILL.md from elsewhere works too, as long as I have its tools."
      >
        {(p) => (
          <Textarea
            {...p}
            required
            rows={12}
            maxLength={24000}
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" busy={save.isPending}>
        {slug ? "Save it" : "Learn it"}
      </Button>
    </form>
  );
}
