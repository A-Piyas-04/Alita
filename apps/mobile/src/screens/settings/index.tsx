import { type Profile, SETTINGS_PARTS, type SettingsPart, isSettingsPart } from "@alita/api-client";
import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { ChevronRight } from "@/components/icons";
import { LookPicker } from "@/components/look";
import { Page, Title } from "@/components/page";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Item, List, Plate, RowButton } from "@/components/ui";
import { useMe } from "@/lib/data";
import { type Save, useSave } from "@/lib/save";
import { useColors } from "@/lib/theme";
import { AccountPart } from "./account";
import { AiPart } from "./ai";
import { CalendarPart } from "./calendar";
import { ConnectionsPart } from "./connections";
import { NotificationsPart } from "./notifications";
import { AutonomyPart, ProfilePart } from "./profile";
import { SkillsPart } from "./skills";
import { VoicePart } from "./voice";

const VIEWS: Record<SettingsPart, React.FC<{ me: Profile; save: Save }>> = {
  profile: ProfilePart,
  voice: VoicePart,
  notifications: NotificationsPart,
  autonomy: AutonomyPart,
  calendar: CalendarPart,
  connections: ConnectionsPart,
  skills: SkillsPart,
  ai: AiPart,
  privacy: AccountPart,
};

/** The subjects first, each saying where it stands. One of them opens as a screen of its own. */
export function SettingsScreen() {
  const me = useMe();
  const { mutate: save } = useSave();
  const wanted = useLocalSearchParams<{ tab?: string }>().tab;
  const part = isSettingsPart(wanted) ? wanted : null;
  const Part = part && VIEWS[part];
  return (
    <Page nested>
      <Title nested>{part ? SETTINGS_PARTS.find((p) => p.id === part)!.label : "Settings"}</Title>
      {!part && (
        <View style={{ marginBottom: 20 }}>
          <LookPicker />
        </View>
      )}
      <Show query={me} lines={8} label="Loading your settings">
        {(profile) =>
          Part ? (
            <Plate>
              <Part me={profile} save={save} />
            </Plate>
          ) : (
            <Subjects me={profile} />
          )
        }
      </Show>
    </Page>
  );
}

function Subjects({ me }: { me: Profile }) {
  const c = useColors();
  return (
    <List>
      {SETTINGS_PARTS.map((p) => (
        <Item key={p.id}>
          <RowButton
            style={{ minHeight: 68 }}
            onPress={() => router.push({ pathname: "/settings", params: { tab: p.id } })}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <T weight="500">{p.label}</T>
                <T size="label" tone="muted" num>
                  {p.now(me)}
                </T>
              </View>
              <ChevronRight size={16} color={c.textFaint} />
            </View>
          </RowButton>
        </Item>
      ))}
    </List>
  );
}
