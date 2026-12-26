import type { jsPDF as JsPdf } from "jspdf";

/*
 * Monta um PDF A4 com papel timbrado a partir de blocos de texto. Aqui não entra HTML: o que a
 * pessoa digitou sai como texto, o arquivo fica leve, dá para selecionar e a página quebra sozinha.
 */

export interface ImagemPdf {
  dataUrl: string;
  largura: number;
  altura: number;
}

export interface TimbrePdf {
  clinica: string;
  linhas: string[];
  logo?: ImagemPdf | null;
}

export interface AssinaturaPdf {
  nome: string;
  registro: string;
  imagem?: ImagemPdf | null;
}

export interface ColunaPdf {
  titulo: string;
  /** Largura proporcional às outras colunas. */
  peso: number;
  direita?: boolean;
}

export type BlocoPdf =
  | { tipo: "subtitulo"; texto: string }
  | { tipo: "campos"; itens: [string, string][] }
  | { tipo: "texto"; rotulo?: string; texto: string }
  | { tipo: "tabela"; colunas: ColunaPdf[]; linhas: string[][]; vazio?: string }
  | { tipo: "registro"; titulo: string; detalhe?: string; texto: string };

export interface DocumentoPdf {
  titulo: string;
  sub?: string;
  blocos: BlocoPdf[];
  assinatura?: AssinaturaPdf | null;
  /** "Emitido por ... em ...", no rodapé de todas as páginas. */
  rodape: string;
}

type Cor = [number, number, number];
const AZUL: Cor = [31, 86, 255];
const MARINHO: Cor = [3, 41, 82];
const TINTA: Cor = [15, 23, 42];
const CINZA: Cor = [90, 102, 121];
const LINHA: Cor = [203, 213, 225];

const PAGINA = { largura: 210, altura: 297 };
const MARGEM = 16;
const UTIL = PAGINA.largura - MARGEM * 2;
const FIM = PAGINA.altura - 18;
const mm = (pt: number) => pt * 0.3528;

const TROCAS: Record<string, string> = { "→": "->", "←": "<-", "≥": ">=", "≤": "<=", "≠": "<>", "−": "-", "✓": "x", "✔": "x", "\u2028": "\n", "\u2029": "\n", "\t": "    " };
const FORA_DA_FONTE = /[^\n\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/gu;

/** A fonte padrão do PDF só tem os caracteres ocidentais: troca o que dá e tira o resto (emoji). */
export function textoPdf(v: unknown): string {
  return String(v ?? "")
    .replace(/\r\n?/g, "\n")
    .normalize("NFC")
    .replace(/[→←≥≤≠−✓✔\u2028\u2029\t]/g, (c) => TROCAS[c])
    .replace(FORA_DA_FONTE, (c) => c.normalize("NFD").replace(FORA_DA_FONTE, ""));
}

export function montarPdf(doc: JsPdf, timbre: TimbrePdf, documento: DocumentoPdf) {
  let y = MARGEM;

  const fonte = (tamanho: number, cor: Cor, negrito = false) => {
    doc.setFont("helvetica", negrito ? "bold" : "normal");
    doc.setFontSize(tamanho);
    doc.setTextColor(...cor);
  };
  const quebrar = (t: string, largura: number): string[] => doc.splitTextToSize(textoPdf(t), largura) as string[];
  const novaPagina = () => {
    doc.addPage();
    y = MARGEM;
    fonte(8, CINZA);
    doc.text(quebrar(`${timbre.clinica} · ${documento.titulo}`, UTIL)[0] || "", MARGEM, y + 2);
    doc.setDrawColor(...LINHA);
    doc.line(MARGEM, y + 4.5, PAGINA.largura - MARGEM, y + 4.5);
    y += 11;
  };
  const caber = (altura: number) => {
    if (y + altura > FIM) novaPagina();
  };
  const caixa = (img: ImagemPdf, largura: number, altura: number) => {
    const k = Math.min(largura / img.largura, altura / img.altura);
    return { l: img.largura * k, a: img.altura * k };
  };
  /** Escreve um parágrafo e quebra a página no meio dele se precisar. */
  const paragrafo = (t: string, tamanho: number, cor: Cor, { negrito = false, recuo = 0 } = {}) => {
    const passo = mm(tamanho) * 1.38;
    fonte(tamanho, cor, negrito);
    for (const linha of quebrar(t, UTIL - recuo)) {
      if (y + passo > FIM) {
        novaPagina();
        fonte(tamanho, cor, negrito);
      }
      doc.text(linha, MARGEM + recuo, y + mm(tamanho));
      y += passo;
    }
  };

  // Cabeçalho
  doc.setFillColor(...AZUL);
  doc.rect(MARGEM, y, UTIL, 1.2, "F");
  y += 6;
  const topo = y;
  let xTexto = MARGEM;
  let alturaLogo = 0;
  if (timbre.logo) {
    const { l, a } = caixa(timbre.logo, 42, 17);
    doc.addImage(timbre.logo.dataUrl, MARGEM, topo, l, a);
    xTexto += l + 5;
    alturaLogo = a;
  }
  const larguraTexto = PAGINA.largura - MARGEM - xTexto;
  fonte(14, MARINHO, true);
  for (const linha of quebrar(timbre.clinica, larguraTexto)) {
    doc.text(linha, xTexto, y + 4.6);
    y += 6;
  }
  fonte(8.5, CINZA);
  for (const l of timbre.linhas.filter(Boolean)) {
    for (const linha of quebrar(l, larguraTexto)) {
      doc.text(linha, xTexto, y + 3);
      y += 4.1;
    }
  }
  y = Math.max(y, topo + alturaLogo) + 3;
  doc.setDrawColor(...LINHA);
  doc.line(MARGEM, y, PAGINA.largura - MARGEM, y);
  y += 7;

  paragrafo(documento.titulo, 14, AZUL, { negrito: true });
  if (documento.sub) paragrafo(documento.sub, 9.5, CINZA);
  y += 3;

  const campos = (itens: [string, string][]) => {
    const coluna = (UTIL - 8) / 2;
    for (let i = 0; i < itens.length; i += 2) {
      const par = itens.slice(i, i + 2).map(([rotulo, valor]) => {
        fonte(10, TINTA);
        return { rotulo, linhas: quebrar(valor || "Não informado", coluna) };
      });
      const altura = 4.4 + Math.max(...par.map((p) => p.linhas.length)) * 4.9 + 2;
      caber(altura);
      par.forEach((p, n) => {
        const x = MARGEM + n * (coluna + 8);
        fonte(8, CINZA);
        doc.text(textoPdf(p.rotulo), x, y + 3);
        fonte(10, TINTA);
        p.linhas.forEach((l, k) => doc.text(l, x, y + 7.9 + k * 4.9));
      });
      y += altura;
    }
    y += 2;
  };

  const tabela = (colunas: ColunaPdf[], linhas: string[][], vazio = "Nada registrado.") => {
    if (!linhas.length) {
      paragrafo(vazio, 10, CINZA);
      y += 3;
      return;
    }
    const total = colunas.reduce((n, c) => n + c.peso, 0);
    const larguras = colunas.map((c) => (c.peso / total) * UTIL);
    const xs = larguras.map((_, i) => MARGEM + larguras.slice(0, i).reduce((a, b) => a + b, 0));
    const PASSO = 4.3;
    const escrever = (t: string, i: number, yy: number) => {
      if (colunas[i].direita) doc.text(t, xs[i] + larguras[i] - 2, yy, { align: "right" });
      else doc.text(t, xs[i] + 2, yy);
    };
    const cabecalho = () => {
      doc.setFillColor(...MARINHO);
      doc.rect(MARGEM, y, UTIL, 7, "F");
      fonte(8.5, [255, 255, 255], true);
      colunas.forEach((c, i) => escrever(quebrar(c.titulo, larguras[i] - 4)[0] || "", i, y + 4.7));
      y += 7;
    };
    caber(7 + PASSO + 4);
    cabecalho();
    for (const linha of linhas) {
      fonte(9, TINTA);
      let resto = colunas.map((_, i) => quebrar(linha[i] ?? "", larguras[i] - 4));
      const inteira = Math.max(...resto.map((r) => r.length)) * PASSO + 3;
      // Linha que cabe numa página não é cortada; a que não cabe continua na seguinte.
      if (y + inteira > FIM && inteira < FIM - MARGEM - 20) {
        novaPagina();
        cabecalho();
      }
      while (resto.some((r) => r.length)) {
        let cabem = Math.floor((FIM - y - 3) / PASSO);
        if (cabem < 1) {
          novaPagina();
          cabecalho();
          cabem = Math.floor((FIM - y - 3) / PASSO);
        }
        const parte = resto.map((r) => r.slice(0, cabem));
        resto = resto.map((r) => r.slice(cabem));
        fonte(9, TINTA);
        parte.forEach((r, i) => r.forEach((t, k) => escrever(t, i, y + 4.2 + k * PASSO)));
        y += Math.max(...parte.map((r) => r.length)) * PASSO + 3;
      }
      doc.setDrawColor(...LINHA);
      doc.line(MARGEM, y, PAGINA.largura - MARGEM, y);
    }
    y += 5;
  };

  for (const b of documento.blocos) {
    if (b.tipo === "subtitulo") {
      caber(20);
      y += 2;
      paragrafo(b.texto, 11.5, MARINHO, { negrito: true });
      y += 1.5;
    } else if (b.tipo === "campos") campos(b.itens);
    else if (b.tipo === "texto") {
      caber(14);
      if (b.rotulo) paragrafo(b.rotulo, 9.5, MARINHO, { negrito: true });
      paragrafo(b.texto || "Não informado.", 10, TINTA);
      y += 3;
    } else if (b.tipo === "tabela") tabela(b.colunas, b.linhas, b.vazio);
    else {
      caber(20);
      paragrafo(b.titulo, 10, MARINHO, { negrito: true });
      if (b.detalhe) paragrafo(b.detalhe, 8.5, CINZA);
      y += 0.8;
      paragrafo(b.texto, 10, TINTA);
      y += 4;
    }
  }

  if (documento.assinatura) {
    const { nome, registro, imagem } = documento.assinatura;
    caber(38);
    y += 22;
    const meio = PAGINA.largura / 2;
    if (imagem) {
      const { l, a } = caixa(imagem, 60, 18);
      doc.addImage(imagem.dataUrl, meio - l / 2, y - a - 0.5, l, a);
    }
    doc.setDrawColor(...TINTA);
    doc.line(meio - 35, y, meio + 35, y);
    fonte(10, TINTA, true);
    doc.text(quebrar(nome, UTIL)[0] || "", meio, y + 5, { align: "center" });
    fonte(8.5, CINZA);
    if (registro) doc.text(quebrar(registro, UTIL)[0] || "", meio, y + 9.2, { align: "center" });
  }

  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p += 1) {
    doc.setPage(p);
    fonte(7.5, CINZA);
    doc.text(quebrar(documento.rodape, UTIL - 30)[0] || "", MARGEM, PAGINA.altura - 9);
    doc.text(`Página ${p} de ${paginas}`, PAGINA.largura - MARGEM, PAGINA.altura - 9, { align: "right" });
  }
}
