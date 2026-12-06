import { History, LockKeyhole } from "lucide-react";
import type { Metadata } from "next";
import { GcProfileBackfillReceiver } from "@/components/admin/gc-profile-backfill";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { getSession } from "@/services/auth";

export const metadata: Metadata = { title: "Completar perfis" };

/** Volta do favorito "Completar perfis": grava o radar dos mapas antigos. Só o super admin. */
export default async function GcProfileBackfillPage() {
  const session = await getSession();
  if (!session?.isSuperAdmin) {
    return (
      <Card>
        <EmptyState
          icon={LockKeyhole}
          title="Acesso restrito ao super admin"
          description="Entre com a conta de super admin neste navegador e clique no botão da GC de novo."
        />
      </Card>
    );
  }
  return (
    <>
      <PageHeader
        title="Completar perfis antigos"
        description="Radar da GC dos mapas importados antes do perfil de jogo."
        actions={<History className="size-5 text-brand" />}
      />
      <Card>
        <CardContent className="pt-5">
          <GcProfileBackfillReceiver />
        </CardContent>
      </Card>
    </>
  );
}
