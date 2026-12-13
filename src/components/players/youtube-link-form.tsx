"use client";

import { ExternalLink, Loader2, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setYoutubeChannel } from "@/app/(app)/configuracoes/actions";
import { youtubeChannelUrl } from "@/lib/youtube";
import { YoutubeIcon } from "../twitch/youtube-icon";
import { Button } from "../ui/button";
import { Input, Label } from "../ui/input";

type Channel = { channelId: string; handle: string | null };

/** Canal do YouTube do jogador: aparece ao vivo no site e nas transmissões dos mixes. */
export function YoutubeLinkForm({ channel }: { channel: Channel | null }) {
  const [value, setValue] = useState("");
  const [current, setCurrent] = useState(channel);
  const [pending, start] = useTransition();

  const save = (input: string) =>
    start(async () => {
      const r = await setYoutubeChannel(input);
      if (r.ok) {
        toast.success(r.message);
        setCurrent(r.channel);
        setValue("");
      } else toast.error(r.message);
    });

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm">
        <YoutubeIcon className="size-5 text-[#FF0033]" />
        {current ? (
          <a
            href={youtubeChannelUrl(current.channelId, current.handle)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-0 items-center gap-1 font-medium break-all hover:text-brand"
          >
            {current.handle ? `youtube.com/@${current.handle}` : "Canal cadastrado"} <ExternalLink className="size-3" />
          </a>
        ) : (
          <span className="text-muted">Nenhum canal cadastrado.</span>
        )}
      </div>
      <div>
        <Label htmlFor="youtube-me">Link do canal</Label>
        <div className="flex gap-2">
          <Input
            id="youtube-me"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="https://www.youtube.com/@seucanal"
            autoComplete="off"
          />
          <Button variant="primary" disabled={pending || !value.trim()} onClick={() => save(value)}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            {current ? "Atualizar" : "Salvar"}
          </Button>
        </div>
        <p className="mt-1.5 text-xs text-subtle">
          Aceita @nome, o link do canal ou o link de um vídeo seu. A gravação da live precisa ficar pública ou não
          listada.
        </p>
      </div>
      {current && (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => save("")}>
          <Trash2 /> Remover canal
        </Button>
      )}
    </div>
  );
}
