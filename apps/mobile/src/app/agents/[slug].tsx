import { useLocalSearchParams } from "expo-router";
import { AgentScreen } from "@/screens/agents";

export default function Agent() {
  return <AgentScreen slug={useLocalSearchParams<{ slug: string }>().slug} />;
}
