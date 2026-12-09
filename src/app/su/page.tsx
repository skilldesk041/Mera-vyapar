import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { buildFullSuControlSnapshot } from "@/lib/su-control-service";
import { SuPortalClient } from "@/components/su/su-portal-client";
import type { SuControlSnapshot } from "@/components/su/su-types";
import { getSuperAdminSession } from "@/lib/su-service";

export const metadata: Metadata = {
  title: "Super Admin Console",
  robots: { index: false, follow: false },
};

async function SuContent() {
  await connection();
  const su = await getSuperAdminSession();
  if (!su) {
    return <SuPortalClient initialSessionEmail={null} initialData={null} />;
  }

  const snapshot = JSON.parse(
    JSON.stringify(buildFullSuControlSnapshot(su.email))
  ) as SuControlSnapshot;
  return (
    <SuPortalClient
      initialSessionEmail={su.email}
      initialData={snapshot}
    />
  );
}

export default function SuperAdminPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] text-sm text-[#667085]">
          Loading Super Admin Console...
        </div>
      }
    >
      <SuContent />
    </Suspense>
  );
}
