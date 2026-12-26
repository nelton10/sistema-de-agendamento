/** Baixa um arquivo gerado na própria tela. */
export function baixarArquivo(nome: string, conteudo: BlobPart, mime: string) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function celula(v: string | number) {
  let t = String(v ?? "");
  // Texto que começa como fórmula (=, @, +, -) o Excel executaria: entra como texto. Número fica igual.
  if (/^[=@\t\r]/.test(t) || (/^[+-]/.test(t) && !/^[+-][\d.,]+$/.test(t))) t = `'${t}`;
  return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/** Planilha (CSV com ; e acentos certos, para abrir direto no Excel em português). */
export function baixarPlanilha(nome: string, linhas: (string | number)[][]) {
  baixarArquivo(nome, "\ufeff" + linhas.map((l) => l.map(celula).join(";")).join("\r\n"), "text/csv;charset=utf-8");
}
