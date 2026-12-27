import type { Metadata } from "next";
import { Suspense } from "react";
import { PlannerScreen } from "@/screens/planner";

export const metadata: Metadata = { title: "Planner" };

export default function Page() {
  return (
    <Suspense>
      <PlannerScreen />
    </Suspense>
  );
}
