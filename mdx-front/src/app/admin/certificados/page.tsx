import type { Metadata } from "next";
import { CertificateDesk } from "@/components/admin/certificate-desk";
import { listarCertificados } from "@/server/events";

export const metadata: Metadata = {
  title: "Certificados",
};

export const instant = false;

export default async function CertificatesPage() {
  const board = await listarCertificados("mdx-2026");

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col px-4 py-8">
      {!board.ok ? (
        <p className="font-heading text-[#330043]">{board.message}</p>
      ) : (
        <CertificateDesk initial={board.data} />
      )}
    </main>
  );
}
