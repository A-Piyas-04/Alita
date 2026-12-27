import type { Metadata } from "next";
import { Suspense } from "react";
import { AgentsScreen } from "@/screens/agents";

export const metadata: Metadata = { title: "Agents" };

export default function Page() {
  return (
    <Suspense>
      <AgentsScreen />
    </Suspense>
  );
}
