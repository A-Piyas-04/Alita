import type { Metadata } from "next";
import { Suspense } from "react";
import { LifeScreen } from "@/screens/life";

export const metadata: Metadata = { title: "Life Hub" };

export default function Page() {
  return (
    <Suspense>
      <LifeScreen />
    </Suspense>
  );
}
