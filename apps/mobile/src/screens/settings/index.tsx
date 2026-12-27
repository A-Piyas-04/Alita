import type { Profile } from "@alita/api-client";
import { useLocalSearchParams } from "expo-router";
import { useRef } from "react";
import { View } from "react-native";
import { Page, type Scroller, Title } from "@/components/page";
import { Show } from "@/components/show";
import { Section } from "@/components/ui";
import { useMe } from "@/lib/data";
import { AccountPart } from "./account";
import { AiPart } from "./ai";
import { CalendarPart } from "./calendar";
import { NotificationsPart } from "./notifications";
import { AutonomyPart, ProfilePart, ThemePart } from "./profile";
import { type Save, useSave } from "./save";
import { VoicePart } from "./voice";

const SECTIONS: { id: string; label: string; View: React.FC<{ me: Profile; save: Save }> }[] = [
  { id: "profile", label: "Profile and time", View: ProfilePart },
  { id: "voice", label: "Voice", View: VoicePart },
  { id: "notifications", label: "Notifications", View: NotificationsPart },
  { id: "autonomy", label: "What I may do alone", View: AutonomyPart },
  { id: "calendar", label: "Calendar", View: CalendarPart },
  { id: "ai", label: "AI status", View: AiPart },
  { id: "privacy", label: "Privacy and account", View: AccountPart },
  { id: "theme", label: "Theme", View: ThemePart },
];

export function SettingsScreen() {
  const me = useMe();
  const { mutate: save } = useSave();
  const wanted = useLocalSearchParams<{ tab?: string }>().tab;
  const scroller = useRef<Scroller>(null);
  const gone = useRef(false);
  return (
    <Page nested ref={scroller}>
      <Title nested>Settings</Title>
      <Show query={me} lines={8} label="Loading your settings">
        {(profile) => (
          <View style={{ gap: 44 }}>
            {SECTIONS.map(({ id, label, View: Part }) => (
              <View
                key={id}
                onLayout={(e) => {
                  if (id !== wanted || gone.current) return;
                  gone.current = true;
                  scroller.current?.scrollTo({ y: e.nativeEvent.layout.y + 60, animated: false });
                }}
              >
                <Section title={label}>
                  <Part me={profile} save={save} />
                </Section>
              </View>
            ))}
          </View>
        )}
      </Show>
    </Page>
  );
}
