import type { Metadata } from "next";
import { Suspense } from "react";
import { FilesScreen } from "@/screens/files";

export const metadata: Metadata = { title: "Files" };

export default function Page() {
  return (
    <Suspense>
      <FilesScreen />
    </Suspense>
  );
}
