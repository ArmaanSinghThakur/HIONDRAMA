"use client";

import React from "react";
import Link from "next/link";
import { AlertCircle, RefreshCw } from "lucide-react";

export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-[80vh] max-w-lg flex-col items-center justify-center px-6 text-center">
      <AlertCircle className="h-12 w-12 text-rose-500" />
      <h1 className="mt-4 text-2xl font-black text-white">Backend Connection Interrupted</h1>
      <p className="mt-2 text-sm text-zinc-400">
        {error?.message || "Unable to reach the FastAPI container on 127.0.0.1:8086."}
      </p>
      <div className="mt-6 flex items-center gap-3">
        <button
          onClick={() => reset()}
          className="inline-flex items-center gap-2 rounded-full bg-rose-500 px-6 py-2.5 text-xs font-extrabold text-white hover:bg-rose-600 cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" />
          Retry Request
        </button>
        <Link
          href="/"
          className="rounded-full border border-white/15 bg-zinc-900 px-5 py-2.5 text-xs font-bold text-zinc-200 hover:bg-zinc-800"
        >
          Back Home
        </Link>
      </div>
    </div>
  );
}