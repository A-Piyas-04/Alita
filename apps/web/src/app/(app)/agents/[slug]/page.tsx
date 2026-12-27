import type { Metadata } from "next";
import { AgentScreen } from "@/screens/agents";

export const metadata: Metadata = { title: "Agent" };

export default async function Page({ params }: PageProps<"/agents/[slug]">) {
  return <AgentScreen slug={(await params).slug} />;
}
