import { PRIVACY, type Profile, REPEAT_DAYS, keys, messageOf } from "@alita/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chips, Select, TimeInput } from "@/components/form";
import { Orbit } from "@/components/orbit";
import { Show } from "@/components/show";
import { Table } from "@/components/surface";
import { T } from "@/components/text";
import { Alert, Button, Field, Input, Plate, Section, Stack, Toggle, Wrap } from "@/components/ui";
import { ask } from "@/lib/ask";
import { calls, useMe } from "@/lib/data";
import { signOut } from "@/lib/session";
import { phoneZone, zoneName, zones } from "@/lib/zones";
import { Pair } from "./settings/profile";

export function WelcomeScreen() {
  const me = useMe();
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Table />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 24, gap: 24 }}
        >
          <View style={{ alignItems: "center" }}>
            <Orbit state="idle" size={148} follow />
          </View>
          <Show query={me} lines={5} label="Getting ready">
            {(profile) => <Start me={profile} />}
          </Show>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Start({ me }: { me: Profile }) {
  const client = useQueryClient();
  const [all] = useState(() => zones());
  const [form, setForm] = useState(() => ({
    display_name: me.display_name,
    timezone: phoneZone(),
    work_start: me.work_start.slice(0, 5),
    work_end: me.work_end.slice(0, 5),
    weekend_days: me.weekend_days,
  }));
  const [agreed, setAgreed] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const go = useMutation({
    mutationFn: () => calls.updateMe({ ...form, privacy_acknowledged: true, onboarded: true }),
    onSuccess: (profile) => {
      client.setQueryData(keys.me, profile);
      // The chat only exists once this has opened the door to it.
      requestAnimationFrame(() => ask(null));
    },
  });
  return (
    <Stack gap={24}>
      <View style={{ gap: 8 }}>
        <T display size="hero" accessibilityRole="header">
          I’m ALITA.
        </T>
        <T tone="muted">
          Four quick things, then tell me what’s on your plate. I learn the rest as we talk.
        </T>
      </View>
      <Plate>
        <Stack gap={24}>
          <Field label="What should I call you?">
            <Input
              accessibilityLabel="What should I call you?"
              autoComplete="name-given"
              maxLength={80}
              value={form.display_name}
              onChangeText={(display_name) => set({ display_name })}
            />
          </Field>
          <Select
            label="Your time zone"
            value={form.timezone}
            onChange={(timezone) => set({ timezone })}
            options={all.map((z) => ({ value: z, label: zoneName(z) }))}
          />
          <Pair>
            <TimeInput
              label="Work can start at"
              value={form.work_start}
              onChange={(work_start) => set({ work_start })}
            />
            <TimeInput
              label="And ends by"
              value={form.work_end}
              onChange={(work_end) => set({ work_end })}
            />
          </Pair>
          <Chips
            label="Your weekend"
            options={REPEAT_DAYS}
            value={form.weekend_days}
            onChange={(days) => set({ weekend_days: [...days].sort((a, b) => a - b) })}
          />
        </Stack>
      </Plate>
      <Plate>
        <Section title="What leaves your ALITA">
          <T tone="muted">{PRIVACY}</T>
          <View style={{ marginTop: 12 }}>
            <Toggle label="I've read this and I'm fine with it" on={agreed} set={setAgreed} />
          </View>
        </Section>
      </Plate>
      {go.isError && <Alert>{messageOf(go.error)}</Alert>}
      <Wrap>
        <Button
          look="primary"
          disabled={!agreed || !form.display_name.trim()}
          busy={go.isPending}
          onPress={() => go.mutate()}
        >
          Start talking
        </Button>
        <Button look="bare" onPress={() => void signOut()}>
          Sign out
        </Button>
      </Wrap>
    </Stack>
  );
}
