import { api, type Timbrado } from "./api";
import { montarPdf, type AssinaturaPdf, type DocumentoPdf, type ImagemPdf } from "./pdf-montagem";

/** Passa qualquer imagem que o navegador abre (webp, svg, png...) para um PNG que o PDF aceita. */
export async function imagemParaPdf(src: string, lado = 700): Promise<ImagemPdf | null> {
  if (!src) return null;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = src;
    await img.decode();
    const k = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const tela = document.createElement("canvas");
    tela.width = Math.max(1, Math.round((img.naturalWidth || 300) * k));
    tela.height = Math.max(1, Math.round((img.naturalHeight || 150) * k));
    tela.getContext("2d")?.drawImage(img, 0, 0, tela.width, tela.height);
    return { dataUrl: tela.toDataURL("image/png"), largura: tela.width, altura: tela.height };
  } catch {
    // Logo fora do ar não impede o documento: ele sai só com o nome da clínica.
    return null;
  }
}

export const nomeDeArquivo = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase() || "documento";

async function assinaturaDe(t: Timbrado, quem: string): Promise<AssinaturaPdf> {
  const p = t.professionals.find((x) => x.id === quem);
  if (!p) return { nome: t.me.name, registro: "" };
  return {
    nome: p.name,
    registro: [p.role, p.registry].filter(Boolean).join(" · "),
    imagem: await imagemParaPdf(p.signature),
  };
}

/**
 * Baixa o documento com o timbre da clínica (dados e logo do cadastro).
 * `assina`: id do profissional; vazio usa quem está logado. A imagem da assinatura só sai para o
 * próprio profissional ou para a gestão; para os outros fica a linha, para assinar à mão.
 */
export async function baixarPdf(arquivo: string, documento: Omit<DocumentoPdf, "rodape" | "assinatura">, assina = "") {
  const [{ jsPDF }, t] = await Promise.all([import("jspdf"), api.particulares.timbrado()]);
  const c = t.clinic;
  const [logo, assinatura] = await Promise.all([imagemParaPdf(c.logoUrl), assinaturaDe(t, assina || t.me.professionalId)]);
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const agora = new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  montarPdf(
    doc,
    { clinica: c.name, linhas: [[c.phone, c.email].filter(Boolean).join(" · "), c.address, c.cnpj ? `CNPJ ${c.cnpj}` : ""], logo },
    { ...documento, assinatura, rodape: `Emitido por ${t.me.name} em ${agora}` },
  );
  doc.save(`${nomeDeArquivo(arquivo)}.pdf`);
}
