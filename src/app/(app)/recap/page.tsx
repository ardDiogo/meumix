import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { RecapStories } from "@/components/recap/recap-stories";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { RECAP_YEAR } from "@/lib/recap";
import { getRecapView, recapAccess } from "@/services/recap";

export const metadata: Metadata = { title: `Recap ${RECAP_YEAR}` };

/** Retrospectiva da temporada na liga atual, em formato de stories. */
export default async function RecapPage() {
  const access = await recapAccess();
  if (!access.allowed) {
    return (
      <>
        <PageHeader title={`Recap ${RECAP_YEAR}`} />
        <Card>
          <EmptyState icon={Sparkles} title="Em breve" description="O Recap da temporada ainda não foi liberado." />
        </Card>
      </>
    );
  }
  const view = await getRecapView();
  return (
    <>
      {!access.open && (
        <p className="mx-auto mb-3 max-w-sm rounded-md border border-border bg-surface-2 px-3 py-2 text-center text-xs text-muted">
          Prévia: só o super admin vê. Libere em Admin → Configurações → Funcionalidades do mix.
        </p>
      )}
      <RecapStories view={view} />
    </>
  );
}
