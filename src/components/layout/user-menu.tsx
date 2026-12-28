"use client";

import { ChevronDown, Loader2, LogIn, LogOut, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { signOut } from "@/app/entrar/actions";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

export interface MenuUser {
  displayName: string;
  avatarUrl?: string | null;
  email: string;
  roleLabel: string | null;
}

export function UserMenu({ user, showAdmin }: { user: MenuUser | null; showAdmin: boolean }) {
  const [leaving, startLeaving] = useTransition();
  if (!user) {
    return (
      <Button variant="primary" size="sm" asChild>
        <Link prefetch={false} href="/entrar">
          <LogIn /> Entrar
        </Link>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex shrink-0 items-center gap-2 rounded-md p-1 pr-2 transition-colors hover:bg-surface-2 data-[state=open]:bg-surface-2">
        <Avatar name={user.displayName} src={user.avatarUrl} size="sm" />
        {/* Nick numa linha só (nicks com espaço quebravam: "a r" / "D"); longo demais: reticências. */}
        <span
          className="hidden max-w-36 truncate text-sm font-medium whitespace-nowrap sm:block"
          title={user.displayName}
        >
          {user.displayName}
        </span>
        <ChevronDown className="hidden size-4 text-muted sm:block" aria-hidden />
        <span className="sr-only">Abrir menu do usuário</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          <div className="font-medium text-fg">{user.displayName}</div>
          <div className="truncate">{user.email}</div>
          {user.roleLabel && (
            <div className="mt-1 text-[11px] font-semibold tracking-wide text-brand uppercase">{user.roleLabel}</div>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {showAdmin && (
          <DropdownMenuItem asChild>
            <Link prefetch={false} href="/admin">
              <ShieldCheck /> Administração
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link prefetch={false} href="/conta">
            <UserRound /> Minha conta
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* Chama a saída direto: com um formulário dentro do menu, o menu fechava (e sumia da
            página) antes de o envio acontecer, e o "Sair" não fazia nada. */}
        <DropdownMenuItem
          disabled={leaving}
          onSelect={(e) => {
            e.preventDefault();
            startLeaving(async () => {
              await signOut();
            });
          }}
        >
          {leaving ? <Loader2 className="animate-spin" /> : <LogOut />} {leaving ? "Saindo…" : "Sair"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
