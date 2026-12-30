import type { Metadata } from "next";
import { Suspense } from "react";
import { WorkScreen } from "@/screens/work";

export const metadata: Metadata = { title: "Work" };

export default function Page() {
  return (
    <Suspense>
      <WorkScreen />
    </Suspense>
  );
}
