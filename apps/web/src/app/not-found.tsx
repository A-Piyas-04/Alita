import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
      <h1 className="font-display text-title font-semibold">There&apos;s nothing here</h1>
      <p className="mt-2 text-muted">The link may be old, or the page has moved.</p>
      <Link
        href="/today"
        className="mt-5 inline-flex min-h-12 w-fit items-center rounded-control border border-line px-5 text-label font-medium hover:bg-raised"
      >
        Go to Today
      </Link>
    </main>
  );
}
