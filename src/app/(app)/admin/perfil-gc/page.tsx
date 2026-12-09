import { LockKeyhole, Radar } from "lucide-react";
import type { Metadata } from "next";
import { GcBackfill } from "@/components/admin/gc-backfill";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { GcMapStored } from "@/lib/gc-api";
import { needsExtras } from "@/lib/gc-backfill";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { allPages } from "@/services/db-batch";
import { getSession } from "@/services/auth";

export const metadata: Metadata = { title: "Completar perfil da GC" };
export const dynamic = "force-dynamic";

/** Ferramenta temporária: Fragging e Lurking nos mixes importados antes da atualização da GC. */
export default async function GcBackfillPage() {
  const session = await getSession();
  const admin = createSupabaseAdminClient();
  if (!session?.isSuperAdmin || !admin) {
    return (
      <Card>
        <EmptyState
          icon={LockKeyhole}
          title="Acesso restrito ao super admin"
          description="Entre com a conta de super admin neste navegador e abra esta página de novo."
        />
      </Card>
    );
  }
  // Só os jogadores de cada mapa (o resto do JSON não é preciso aqui).
  const rows = await allPages<{ gc_match_id: string | null; players: unknown }>((from, to) =>
    admin
      .from("match_gc_maps")
      .select("gc_match_id, players:data->players")
      .order("match_id")
      .order("map_order")
      .range(from, to),
  );
  const pending = rows.filter((r) => r.gc_match_id && needsExtras({ players: Array.isArray(r.players) ? r.players : [] } as GcMapStored));
  const ids = [...new Set(pending.map((r) => r.gc_match_id!))];
  return (
    <>
      <PageHeader
        title="Completar perfil da GC"
        description="Busca na GC o Fragging e o Lurking dos mixes importados antes da atualização. Só acrescenta esses dois eixos: nenhum outro dado muda."
        actions={<Radar className="size-5 text-brand" />}
      />
      <Card>
        <CardContent className="pt-5">
          <GcBackfill pending={ids} maps={pending.length} />
        </CardContent>
      </Card>
    </>
  );
}
