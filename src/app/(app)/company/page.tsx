import { Suspense } from "react";
import { connection } from "next/server";
import AppLoading from "../loading";
import { assertPermission, requireSession } from "@/lib/auth";
import {
  getCentralInventory,
  getCompanyOverview,
  listStockTransfers,
} from "@/lib/company-service";
import { ErrorState, PageContainer } from "@/components/ui/primitives";
import { CompanyClient } from "@/components/company/company-client";

async function CompanyAdminContent() {
  await connection();
  const ctx = await requireSession();

  if (!assertPermission(ctx, "company:view")) {
    return (
      <PageContainer>
        <ErrorState message="Your role does not have permission to access Company Admin." />
      </PageContainer>
    );
  }

  let overview: unknown;
  let inventory: unknown;
  let transfers: unknown;
  try {
    overview = JSON.parse(JSON.stringify(getCompanyOverview(ctx.activeBusiness.id)));
    inventory = JSON.parse(JSON.stringify(getCentralInventory(ctx.activeBusiness.id)));
    transfers = JSON.parse(JSON.stringify(listStockTransfers(ctx.activeBusiness.id)));
  } catch (err) {
    return (
      <PageContainer>
        <ErrorState
          message={
            err instanceof Error
              ? err.message
              : "Unable to load Company Admin workspace."
          }
        />
      </PageContainer>
    );
  }

  return (
    <CompanyClient
      initialOverview={overview as never}
      initialInventory={inventory as never}
      initialTransfers={transfers as never}
    />
  );
}

export default function CompanyAdminPage() {
  return (
    <Suspense fallback={<AppLoading />}>
      <CompanyAdminContent />
    </Suspense>
  );
}
