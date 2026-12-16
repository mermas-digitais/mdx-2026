"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  enviarCertificados,
  listarCertificados,
  type CertificateBoard,
  type CertificateItem,
  type CertificateKind,
  type CertificateSend,
} from "@/server/events";

const when = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Fortaleza",
});

export function CertificateDesk({ initial }: { initial: CertificateBoard }) {
  const router = useRouter();
  const [board, setBoard] = useState(initial);
  const [tab, setTab] = useState<"people" | "teams">("people");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const rows = tab === "people" ? board.participants : board.teams;
  const kind: CertificateKind = tab === "people" ? "participant" : "team";
  const visible = useMemo(() => filterRows(rows, query), [rows, query]);
  const pending = useMemo(
    () => [...board.participants, ...board.teams].filter((row) => !row.blocked && !row.sentAt),
    [board],
  );
  const sent = useMemo(
    () => [...board.participants, ...board.teams].filter((row) => row.sentAt).length,
    [board],
  );
  const blocked = useMemo(
    () => [...board.participants, ...board.teams].filter((row) => row.blocked).length,
    [board],
  );

  async function reload() {
    const fresh = await listarCertificados(board.event.slug);
    if (fresh.ok) setBoard(fresh.data);
    router.refresh();
  }

  async function sendAll() {
    const queue = [
      ...board.participants.filter((row) => !row.blocked && !row.sentAt).map((row) => ({ kind: "participant" as const, id: row.id })),
      ...board.teams.filter((row) => !row.blocked && !row.sentAt).map((row) => ({ kind: "team" as const, id: row.id })),
    ];
    if (queue.length === 0 || sending) return;
    setSending(true);
    setNotice(null);
    let sentCount = 0;
    let failed = 0;
    const total = queue.length;
    let done = 0;
    try {
      while (queue.length > 0) {
        const batch = queue.splice(0, 10);
        setProgress(`Enviando ${done} de ${total}`);
        const result = await enviarCertificados(board.event.slug, batch, false);
        if (!result.ok) {
          setNotice(result.message);
          break;
        }
        apply(result.data);
        for (const item of result.data.results) {
          if (item.status === "sent") sentCount += 1;
          else if (item.status === "error") failed += 1;
        }
        done += batch.length;
      }
      setNotice(sendSummary(sentCount, failed));
    } finally {
      setProgress(null);
      setSending(false);
      await reload();
    }
  }

  function apply(payload: CertificateSend) {
    setBoard((current) => ({
      ...current,
      participants: current.participants.map((row) => patchRow(row, "participant", payload.results)),
      teams: current.teams.map((row) => patchRow(row, "team", payload.results)),
    }));
  }

  async function resend(rowKind: CertificateKind, id: string) {
    if (sending) return;
    setPendingId(id);
    setNotice(null);
    const result = await enviarCertificados(board.event.slug, [{ kind: rowKind, id }], true);
    setPendingId(null);
    if (!result.ok) {
      setNotice(result.message);
      return;
    }
    const item = result.data.results[0];
    setNotice(item?.status === "sent" ? "Certificado reenviado." : item?.message || "Não foi possível reenviar.");
    await reload();
  }

  return (
    <div className="flex flex-col gap-6 text-[#330043]">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-[#7A6B86]">{board.event.title}</p>
          <h1 className="font-heading text-3xl">Certificados</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#7A6B86]">
            Quem fez check-in na inscrição recebe o certificado de 16 horas no e-mail dessa inscrição.
            A equipe recebe um certificado coletivo no e-mail do orientador, só com alunas e orientador presentes.
          </p>
        </div>
        <button
          type="button"
          className="rounded-full bg-[#330043] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          disabled={sending || pending.length === 0}
          onClick={() => void sendAll()}
        >
          {sending
            ? "Enviando…"
            : pending.length === 0
              ? "Nenhum certificado pendente"
              : pending.length === 1
                ? "Enviar 1 certificado"
                : `Enviar ${pending.length} certificados`}
        </button>
      </header>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Participantes" value={board.participants.length} />
        <Stat label="Equipes" value={board.teams.length} />
        <Stat label="Enviados" value={sent} />
        <Stat label="Bloqueados" value={blocked} />
      </dl>

      {progress ? <p role="status" className="text-sm font-semibold">{progress}</p> : null}
      {notice ? <p role="status" className="text-sm font-semibold">{notice}</p> : null}

      <div className="flex flex-wrap gap-2">
        <TabButton current={tab} value="people" onClick={setTab}>
          {`Participantes (${board.participants.length})`}
        </TabButton>
        <TabButton current={tab} value="teams" onClick={setTab}>
          {`Equipes (${board.teams.length})`}
        </TabButton>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-[#7A6B86]">Busca</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={tab === "people" ? "Nome, e-mail ou CPF no texto" : "Equipe, e-mail ou nomes"}
          className="h-10 w-full rounded-xl border border-[#E7DFF0] bg-white px-3 text-sm text-[#330043] outline-none focus:border-[#9B6DFF]"
        />
      </label>

      {visible.length === 0 ? (
        <p className="rounded-2xl bg-white px-4 py-3 text-sm text-[#7A6B86]">
          {query.trim()
            ? "Nada encontrado nessa busca."
            : tab === "people"
              ? "Nenhum participante com check-in."
              : "Nenhuma equipe com presença no credenciamento."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((row) => (
            <li key={row.id} className="rounded-2xl bg-white px-4 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-heading text-xl">{row.label}</h2>
                  <p className="mt-1 text-sm text-[#7A6B86]">{row.email || "Sem e-mail"}</p>
                </div>
                <Status row={row} />
              </div>
              {row.summary ? <p className="mt-3 text-sm leading-relaxed">{row.summary}</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {row.summary ? (
                  <a
                    className={quietButton}
                    href={`/api/certificados/${encodeURIComponent(board.event.slug)}/${kind}/${row.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Ver certificado
                  </a>
                ) : null}
                {!row.blocked && (row.sentAt || row.lastError) ? (
                  <button
                    type="button"
                    className={quietButton}
                    disabled={sending || pendingId === row.id}
                    onClick={() => void resend(kind, row.id)}
                  >
                    {pendingId === row.id ? "Reenviando…" : "Reenviar"}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function filterRows(rows: CertificateItem[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter((row) =>
    [row.label, row.email, row.summary, row.blocked ?? "", row.lastError ?? ""].some((value) =>
      value.toLowerCase().includes(needle),
    ),
  );
}

function patchRow(
  row: CertificateItem,
  kind: CertificateKind,
  results: CertificateSend["results"],
): CertificateItem {
  const match = results.find((item) => item.kind === kind && item.id === row.id);
  if (!match || match.status === "skipped") return row;
  if (match.status === "sent") return { ...row, sentAt: new Date().toISOString(), lastError: null };
  return { ...row, lastError: match.message };
}

function sendSummary(sent: number, failed: number): string {
  const ok = sent === 1 ? "1 certificado enviado." : `${sent} certificados enviados.`;
  if (!failed) return ok;
  const bad = failed === 1 ? "1 falhou." : `${failed} falharam.`;
  return `${ok} ${bad}`;
}

function Status({ row }: { row: CertificateItem }) {
  if (row.blocked) return <p className="text-sm font-semibold text-[#BE185D]">{row.blocked}</p>;
  return (
    <div className="text-right text-sm">
      {row.sentAt ? <p className="font-semibold">Enviado em {when.format(new Date(row.sentAt))}</p> : <p>Pendente</p>}
      {row.lastError ? <p className="mt-1 font-semibold text-[#BE185D]">{row.lastError}</p> : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-white px-4 py-3">
      <dt className="text-xs text-[#7A6B86]">{label}</dt>
      <dd className="font-heading text-2xl">{value}</dd>
    </div>
  );
}

function TabButton({
  current,
  value,
  onClick,
  children,
}: {
  current: "people" | "teams";
  value: "people" | "teams";
  onClick: (value: "people" | "teams") => void;
  children: string;
}) {
  const active = current === value;
  return (
    <button
      type="button"
      onClick={() => onClick(value)}
      className={`rounded-full px-4 py-2 text-sm font-semibold ${active ? "bg-[#330043] text-white" : "bg-white text-[#330043]"}`}
    >
      {children}
    </button>
  );
}

const quietButton = "inline-flex rounded-full bg-[#F6F1FB] px-4 py-2 text-sm font-semibold text-[#330043] disabled:opacity-60";
