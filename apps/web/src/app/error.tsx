"use client";

import { Button } from "@/components/ui";

export default function Failed({ reset }: { reset: () => void }) {
  return (
    <main role="alert" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
      <h1 className="font-display text-title font-semibold">This page broke</h1>
      <p className="mt-2 text-muted">Your data is safe on the server. Opening it again helps.</p>
      <Button className="mt-5 w-fit" onClick={reset}>
        Open it again
      </Button>
    </main>
  );
}
