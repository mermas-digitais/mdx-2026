import { NextResponse } from "next/server";
import { readSessionToken } from "@/lib/session-token";
import { panelToken } from "@/server/panel-cookie";
import { cookies } from "next/headers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string; kind: string; id: string }> },
) {
  const { slug, kind, id } = await context.params;
  if (kind !== "participant" && kind !== "team") {
    return NextResponse.json({ message: "Certificado não encontrado." }, { status: 404 });
  }

  const panel = await panelToken();
  const cookie = (await cookies()).toString();
  const token = panel ? null : await readSessionToken(cookie);
  const apiToken = panel ?? token?.apiToken;
  if (typeof apiToken !== "string") {
    return NextResponse.json({ message: "Faça login para continuar." }, { status: 401 });
  }

  const segment = kind === "participant" ? "participants" : "teams";
  const api = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
  const response = await fetch(
    `${api}/api/admin/events/${encodeURIComponent(slug)}/certificates/${segment}/${encodeURIComponent(id)}/pdf`,
    {
      headers: { Authorization: `Bearer ${apiToken}` },
      cache: "no-store",
    },
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    return NextResponse.json(
      { message: body?.message ?? "Não foi possível abrir o certificado." },
      { status: response.status },
    );
  }

  const bytes = await response.arrayBuffer();
  const headers = new Headers();
  headers.set("content-type", "application/pdf");
  headers.set("content-disposition", 'inline; filename="certificado-mdx-steam-2026.pdf"');
  return new NextResponse(bytes, { status: 200, headers });
}
