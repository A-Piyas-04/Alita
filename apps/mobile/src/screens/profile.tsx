import { router } from "expo-router";
import {
  Activity,
  Brain,
  ChevronRight,
  Compass,
  Settings as SettingsIcon,
} from "@/components/icons";
import { useState } from "react";
import { View } from "react-native";
import { Page, Title } from "@/components/page";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Button, Item, List, RowButton } from "@/components/ui";
import { useApprovals, useMe } from "@/lib/data";
import { signOut } from "@/lib/session";
import { useColors } from "@/lib/theme";

const NESTED = [
  { href: "/life", label: "Life Hub", icon: Compass },
  { href: "/memory", label: "Memory", icon: Brain },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
] as const;

/** The way into everything that doesn't fit in five tabs. */
export function ProfileScreen() {
  const c = useColors();
  const me = useMe();
  const waiting = useApprovals().data?.items.length ?? 0;
  const [leaving, setLeaving] = useState(false);
  return (
    <Page>
      <Title>Profile</Title>
      <Show query={me} lines={2}>
        {(p) => (
          <View style={{ marginBottom: 24 }}>
            <T size="heading">{p.display_name || "You"}</T>
            <T size="label" tone="muted">
              {p.email}
            </T>
          </View>
        )}
      </Show>
      <List>
        {NESTED.map(({ href, label, icon: Icon }) => (
          <Item key={href}>
            <RowButton onPress={() => router.push(href)}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
                <Icon size={20} color={c.textMuted} />
                <T style={{ flex: 1 }}>{label}</T>
                {href === "/activity" && waiting > 0 && (
                  <T size="label" tone="accent" num>
                    {waiting} waiting
                  </T>
                )}
                <ChevronRight size={16} color={c.textFaint} />
              </View>
            </RowButton>
          </Item>
        ))}
      </List>
      <Button
        style={{ alignSelf: "flex-start", marginTop: 32 }}
        busy={leaving}
        onPress={() => {
          setLeaving(true);
          void signOut();
        }}
      >
        Sign out
      </Button>
    </Page>
  );
}
