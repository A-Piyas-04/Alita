import { router } from "expo-router";
import { View } from "react-native";
import {
  Activity,
  Brain,
  BriefcaseBusiness,
  Files,
  Settings as SettingsIcon,
  Users,
} from "@/components/icons";
import { Lamp } from "@/components/look";
import { Page, Title } from "@/components/page";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Key } from "@/components/ui";
import { useApprovals, useMe } from "@/lib/data";
import { radius, useColors } from "@/lib/theme";

const NESTED = [
  { href: "/work", label: "Work", hint: "What I do on my own", icon: BriefcaseBusiness },
  { href: "/agents", label: "Agents", hint: "Who does what for you", icon: Users },
  { href: "/activity", label: "Activity", hint: "What changed, and why", icon: Activity },
  { href: "/memory", label: "Memory", hint: "Everything I know", icon: Brain },
  { href: "/files", label: "Files", hint: "Yours, and what I made", icon: Files },
  { href: "/settings", label: "Settings", hint: "Voice, times, privacy", icon: SettingsIcon },
] as const;

/** Everything that doesn't fit on the dock, one press from here. */
export function ProfileScreen() {
  const c = useColors();
  const me = useMe();
  const waiting = useApprovals().data?.items.length ?? 0;
  return (
    <Page>
      <Title action={<Lamp />}>More</Title>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
        {NESTED.map(({ href, label, hint, icon: Icon }) => {
          const wait = href === "/activity" && waiting > 0 ? `${waiting} waiting` : null;
          return (
            <Key
              key={href}
              deep={4}
              round={radius.card}
              accessibilityLabel={[label, hint, wait].filter(Boolean).join(". ")}
              onPress={() => router.push(href)}
              style={{ flexBasis: "45%", flexGrow: 1 }}
              face={{
                flexGrow: 1,
                minHeight: 148,
                padding: 16,
                gap: 16,
                justifyContent: "space-between",
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Icon size={24} color={c.textMuted} />
                {wait && (
                  <View
                    style={{
                      borderRadius: 999,
                      paddingHorizontal: 8,
                      backgroundColor: c.accentSoft,
                    }}
                  >
                    <T size="caption" weight="500" tone="accent" num>
                      {wait}
                    </T>
                  </View>
                )}
              </View>
              <View>
                <T size="heading">{label}</T>
                <T size="label" tone="muted">
                  {hint}
                </T>
              </View>
            </Key>
          );
        })}
      </View>
      <Show query={me} lines={2}>
        {(p) => (
          <T size="label" tone="muted" style={{ textAlign: "center", marginTop: 32 }}>
            Signed in as {p.display_name || p.email}
          </T>
        )}
      </Show>
    </Page>
  );
}
