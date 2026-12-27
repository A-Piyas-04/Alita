import type { Metadata } from "next";
import { Suspense } from "react";
import { TodayScreen } from "@/screens/today";

export const metadata: Metadata = { title: "Today" };

export default function Page() {
  return (
    <Suspense>
      <TodayScreen />
    </Suspense>
  );
}
