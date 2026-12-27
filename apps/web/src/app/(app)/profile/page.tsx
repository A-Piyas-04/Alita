import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileScreen } from "@/screens/profile";

export const metadata: Metadata = { title: "Profile" };

export default function Page() {
  return (
    <Suspense>
      <ProfileScreen />
    </Suspense>
  );
}
