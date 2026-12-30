import { NEW_SKILL, OUTPUTS, type Skill, keys, skillText } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Button, Field, Input, Item, More, Stack, Switch } from "@/components/ui";
import { calls, useAction } from "@/lib/data";

const REFRESH = ["skills"] as const;

/** How she does certain kinds of work, and room for the ways of the person she works for. */
export function SkillsPart() {
  const list = useQuery({ queryKey: keys.skills, queryFn: calls.skills });
  return (
    <Stack gap={20}>
      <T size="label" tone="muted">
        A skill tells me how a kind of work is done well, and which tools it needs. I use one when
        it fits, or when you choose it. It never lets me do more than you allow.
      </T>
      <Show query={list} lines={5}>
        {(all) => (
          <Stack>
            {all.map((s) => (
              <One key={s.slug} skill={s} />
            ))}
          </Stack>
        )}
      </Show>
      <More label="Teach me one">
        <Editor start={NEW_SKILL} />
      </More>
    </Stack>
  );
}

function One({ skill: s }: { skill: Skill }) {
  const set = useAction((on: boolean) => calls.switchSkill(s.slug, on), { refresh: REFRESH });
  const remove = useAction(() => calls.removeSkill(s.slug), {
    refresh: REFRESH,
    say: "Forgotten.",
  });
  const output = OUTPUTS.find((o) => o.value === s.output)!.label.toLowerCase();
  return (
    <Item style={{ paddingBottom: 16, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 16, alignItems: "flex-start" }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T weight="500">{s.name}</T>
          <T size="label" tone="muted">
            {s.what}
          </T>
        </View>
        <Switch
          label={s.name}
          checked={set.isPending ? set.variables : s.enabled}
          onChange={(on) => set.mutate(on)}
        />
      </View>
      <More label={s.built_in ? "How I do it" : "Change it"}>
        {s.built_in ? (
          <Stack gap={12}>
            <T size="label" tone="muted">
              {`Gives you ${output}. Uses ${s.tools.join(", ")}.`}
            </T>
            <T size="label">{s.instructions}</T>
          </Stack>
        ) : (
          <Stack gap={12}>
            <Editor start={skillText(s)} slug={s.slug} />
            <Button
              small
              look="danger"
              style={{ alignSelf: "flex-start" }}
              busy={remove.isPending}
              onPress={() => remove.mutate()}
            >
              Forget it
            </Button>
          </Stack>
        )}
      </More>
    </Item>
  );
}

function Editor({ start, slug }: { start: string; slug?: string }) {
  const [text, setText] = useState(start);
  const save = useAction(() => (slug ? calls.updateSkill(slug, text) : calls.addSkill(text)), {
    refresh: REFRESH,
    say: (s) => `I know how to do “${s.name}” now.`,
  });
  return (
    <Stack gap={12}>
      <Field
        label="The skill"
        hint="Name, description and tools at the top, then the steps in your own words."
      >
        <Input
          accessibilityLabel="The skill"
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={24000}
          style={{ minHeight: 260, textAlignVertical: "top" }}
          value={text}
          onChangeText={setText}
        />
      </Field>
      <Button
        style={{ alignSelf: "flex-start" }}
        disabled={!text.trim()}
        busy={save.isPending}
        onPress={() => save.mutate()}
      >
        {slug ? "Save it" : "Learn it"}
      </Button>
    </Stack>
  );
}
