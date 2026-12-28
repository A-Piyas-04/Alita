import { Tabs } from "expo-router/js-tabs";
import { Text } from "react-native";
import { CalendarDays, MessageCircle, Sun, UserRound, Users } from "@/components/icons";
import { FONTS, type, useColors } from "@/lib/theme";

const TABS = [
  { name: "today", title: "Today", Icon: Sun },
  { name: "chat", title: "Chat", Icon: MessageCircle },
  { name: "planner", title: "Planner", Icon: CalendarDays },
  { name: "agents", title: "Agents", Icon: Users },
  { name: "profile", title: "Profile", Icon: UserRound },
];

export default function TabsLayout() {
  const c = useColors();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: c.bg },
        tabBarActiveTintColor: c.text,
        tabBarInactiveTintColor: c.textFaint,
        tabBarStyle: { backgroundColor: c.bg, borderTopColor: c.border, elevation: 0 },
        // The composer sits on the keyboard, not on a row of tabs.
        tabBarHideOnKeyboard: true,
      }}
    >
      {TABS.map(({ name, title, Icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarIcon: ({ color }) => <Icon size={20} color={color} />,
            // Five words share one row, so they grow only a little with the phone's font size.
            tabBarLabel: ({ color }) => (
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.15}
                style={{ color, fontFamily: FONTS["400"], fontSize: type.caption[0] }}
              >
                {title}
              </Text>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
