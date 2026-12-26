import { formatCurrency, formatDateBr, type FichaParticular, type MonthReport, type SessaoParticular } from "./api";
import { diaDoInstante, mesPorExtenso } from "./datas";
import type { BlocoPdf, DocumentoPdf } from "./pdf-montagem";

/* O conteúdo de cada PDF do sistema. Aqui só se escolhe o que entra; o desenho é do pdf-montagem. */

type Conteudo = Omit<DocumentoPdf, "rodape" | "assinatura">;

export const STATUS_SESSAO: Record<SessaoParticular["status"], string> = {
  scheduled: "Agendada",
  confirmed: "Confirmada",
  waiting: "Compareceu",
  called: "Chamado",
  in_progress: "Em atendimento",
  completed: "Realizada",
  no_show: "Faltou",
  cancelled: "Cancelada",
};
/** O paciente veio: conta no extrato, mesmo que o atendimento ainda não tenha sido encerrado. */
const VEIO = new Set<SessaoParticular["status"]>(["waiting", "called", "in_progress", "completed"]);
export const compareceu = (s: SessaoParticular) => VEIO.has(s.status);

export const cpfBr = (v?: string) => {
  const d = String(v || "").replace(/\D/g, "");
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : v || "";
};
export const telefoneBr = (v?: string) => {
  const d = String(v || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : v || "";
};
const responsavelDe = (r?: { name?: string; relationship?: string; phone?: string }) =>
  [r?.name && r.relationship ? `${r.name} (${r.relationship})` : r?.name, telefoneBr(r?.phone)].filter(Boolean).join(" · ");
const paciente = (p: FichaParticular): [string, string][] => [
  ["Paciente", p.name],
  ["CPF", cpfBr(p.cpf)],
];

export function pdfAnamnese(p: FichaParticular): Conteudo {
  const a = p.anamnese;
  return {
    titulo: "Ficha cadastral e anamnese",
    blocos: [
      {
        tipo: "campos",
        itens: [
          ...paciente(p),
          ["Nascimento", p.birthDate ? formatDateBr(p.birthDate) : ""],
          ["Telefone", telefoneBr(p.phone)],
          ["Responsável", responsavelDe(p.responsible)],
          ["Profissional", p.professionalName],
        ],
      },
      { tipo: "subtitulo", texto: "Anamnese" },
      { tipo: "texto", rotulo: "Queixa principal", texto: a?.queixa || "" },
      { tipo: "texto", rotulo: "Histórico", texto: a?.historico || "" },
      { tipo: "texto", rotulo: "Medicações em uso", texto: a?.medicacoes || "" },
      { tipo: "texto", rotulo: "Observações", texto: a?.observacoes || "" },
      ...(p.materialsPlan ? [{ tipo: "texto", rotulo: "Materiais planejados", texto: p.materialsPlan } as BlocoPdf] : []),
    ],
  };
}

export function totaisDoMes(sessoes: SessaoParticular[]) {
  const feitas = sessoes.filter(compareceu);
  const cobrado = feitas.reduce((n, s) => n + (s.priceCents || 0), 0);
  // Pagamento adiantado de sessão que ainda não aconteceu também entrou no caixa.
  const pago = sessoes.reduce((n, s) => n + (s.paidCents || 0), 0);
  const aberto = feitas.reduce((n, s) => n + Math.max(0, (s.priceCents || 0) - (s.paidCents || 0)), 0);
  return { feitas: feitas.length, faltas: sessoes.filter((s) => s.status === "no_show").length, cobrado, pago, aberto };
}

export function pdfExtrato(p: FichaParticular, mes: string, sessoes: SessaoParticular[]): Conteudo {
  const t = totaisDoMes(sessoes);
  return {
    titulo: "Extrato mensal de atendimentos",
    sub: mesPorExtenso(mes),
    blocos: [
      {
        tipo: "campos",
        itens: [
          ...paciente(p),
          ["Responsável", responsavelDe(p.responsible)],
          ["Sessões realizadas", `${t.feitas}${t.faltas ? ` (e ${t.faltas} ${t.faltas === 1 ? "falta" : "faltas"})` : ""}`],
        ],
      },
      {
        tipo: "tabela",
        colunas: [
          { titulo: "Data", peso: 15 },
          { titulo: "Horário", peso: 11 },
          { titulo: "Profissional", peso: 30 },
          { titulo: "Situação", peso: 16 },
          { titulo: "Valor", peso: 15, direita: true },
          { titulo: "Pago", peso: 15, direita: true },
        ],
        linhas: sessoes.map((s) => [
          formatDateBr(s.date),
          s.time,
          s.professionalName,
          STATUS_SESSAO[s.status],
          compareceu(s) ? formatCurrency(s.priceCents) : "-",
          s.paidCents ? formatCurrency(s.paidCents) : "-",
        ]),
        vazio: "Nenhuma sessão neste mês.",
      },
      {
        tipo: "campos",
        itens: [
          ["Total das sessões realizadas", formatCurrency(t.cobrado)],
          ["Total pago", formatCurrency(t.pago)],
          ["Em aberto", formatCurrency(t.aberto)],
        ],
      },
    ],
  };
}

export function pdfEvolucoes(p: FichaParticular, mes: string, sessoes: SessaoParticular[]): Conteudo {
  const blocos: BlocoPdf[] = [{ tipo: "campos", itens: [...paciente(p), ["Responsável", responsavelDe(p.responsible)], ["Profissional", p.professionalName]] }];
  for (const s of sessoes) {
    const notas = (s.evolucoes || []).filter((e) => !e.draft);
    const quando = `${formatDateBr(s.date)} às ${s.time} · ${STATUS_SESSAO[s.status]}`;
    for (const n of notas) {
      blocos.push({
        tipo: "registro",
        titulo: n.amendment ? `${quando} · Correção${n.reason ? `: ${n.reason}` : ""}` : quando,
        detalhe: [`Registrado por ${[n.author, n.registry].filter(Boolean).join(", ")}`, !n.amendment && s.materials ? `Materiais: ${s.materials}` : ""].filter(Boolean).join(" · "),
        texto: n.text,
      });
    }
  }
  if (blocos.length === 1) blocos.push({ tipo: "texto", texto: "Nenhuma evolução finalizada neste mês." });
  return { titulo: "Evoluções do mês", sub: mesPorExtenso(mes), blocos };
}

export function pdfPacientes(linhas: string[][], filtro: string): Conteudo {
  return {
    titulo: "Lista de pacientes",
    sub: `${linhas.length} ${linhas.length === 1 ? "paciente" : "pacientes"}${filtro ? ` · ${filtro}` : ""}`,
    blocos: [
      {
        tipo: "tabela",
        colunas: [
          { titulo: "Nome", peso: 34 },
          { titulo: "Telefone", peso: 20 },
          { titulo: "Estágio", peso: 18 },
          { titulo: "Última visita", peso: 15 },
          { titulo: "Consultas", peso: 12, direita: true },
          { titulo: "Total pago", peso: 16, direita: true },
        ],
        linhas,
        vazio: "Nenhum paciente neste filtro.",
      },
    ],
  };
}

export function pdfRelatorioDoMes(r: MonthReport): Conteudo {
  const s = r.summary;
  const porcento = (n: number) => `${String(n).replace(".", ",")}%`;
  const producao = (titulo: string, linhas: { name: string; completed: number; producedCents: number }[]): BlocoPdf => ({
    tipo: "tabela",
    colunas: [
      { titulo, peso: 50 },
      { titulo: "Atendimentos", peso: 20, direita: true },
      { titulo: "Produção", peso: 20, direita: true },
    ],
    linhas: linhas.map((x) => [x.name, String(x.completed), formatCurrency(x.producedCents)]),
  });
  return {
    titulo: "Relatório mensal",
    sub: r.label[0].toUpperCase() + r.label.slice(1),
    blocos: [
      {
        tipo: "campos",
        itens: [
          ["Horários marcados", String(s.scheduled)],
          ["Atendimentos feitos", String(s.completed)],
          ["Faltas", `${s.noShow} (${porcento(s.noShowRate)})`],
          ["Cancelados", String(s.cancelled)],
          ["Pacientes novos", String(s.newPatients)],
          ["Produção", formatCurrency(s.producedCents)],
          ["Recebido", formatCurrency(s.receivedCents)],
          ["A receber no mês", formatCurrency(s.receivablePendingCents)],
          ["Em atraso", formatCurrency(s.overdueCents)],
          ["Despesas pagas", formatCurrency(s.expensesCents)],
          ["Repasse da equipe", formatCurrency(s.payoutCents)],
          ["Resultado", formatCurrency(s.resultCents)],
        ],
      },
      { tipo: "subtitulo", texto: "Por profissional" },
      {
        tipo: "tabela",
        colunas: [
          { titulo: "Profissional", peso: 34 },
          { titulo: "Feitos", peso: 10, direita: true },
          { titulo: "Faltas", peso: 10, direita: true },
          { titulo: "Produção", peso: 18, direita: true },
          { titulo: "Recebido", peso: 18, direita: true },
          { titulo: "Repasse", peso: 18, direita: true },
        ],
        linhas: r.byProfessional.map((p) => [p.name, String(p.completed), String(p.noShow), formatCurrency(p.producedCents), formatCurrency(p.receivedCents), formatCurrency(p.payoutCents)]),
      },
      { tipo: "subtitulo", texto: "Por serviço" },
      producao("Serviço", r.byService),
      { tipo: "subtitulo", texto: "Por quem pagou" },
      producao("Pagador", r.byPayer),
    ],
  };
}

type Linha = Record<string, unknown>;
const t = (v: unknown) => String(v ?? "").trim();
const json = <T,>(v: unknown, padrao: T): T => {
  try {
    return (JSON.parse(String(v || "")) as T) ?? padrao;
  } catch {
    return padrao;
  }
};
const FORMAS_STATUS: Record<string, string> = { paid: "Pago", pending: "Pendente", refunded: "Devolvido", cancelled: "Cancelado", canceled: "Cancelado" };

/** Cópia dos dados do paciente (LGPD, art. 18), lida do arquivo completo que o servidor monta. */
export function pdfDadosDoPaciente(dados: Record<string, unknown>): Conteudo {
  const lista = (k: string) => (Array.isArray(dados[k]) ? (dados[k] as Linha[]) : []);
  const p = (dados.paciente || {}) as Linha;
  const resp = json<{ name?: string; relationship?: string; phone?: string }>(p.emergency_contact_json, {});
  const end = json<Record<string, string>>(p.address_json, {});
  const notas = lista("prontuario");
  const finalizadas = notas.filter((n) => n.status !== "draft");
  const rascunhos = notas.length - finalizadas.length;
  const fichas = lista("ficha_particular");
  const mensagens = lista("whatsapp").reduce((n, c) => n + (Array.isArray(c.mensagens) ? c.mensagens.length : 0), 0);
  const quando = (n: Linha) => t(n.encounter_at) || t(n.created_at);
  const itens = (rotulo: string, linhas: string[]): BlocoPdf[] => (linhas.length ? [{ tipo: "texto", rotulo, texto: linhas.join("\n") }] : []);

  const blocos: BlocoPdf[] = [
    {
      tipo: "campos",
      itens: [
        ["Nome", t(p.name)],
        ["CPF", cpfBr(t(p.cpf))],
        ["Nascimento", t(p.birth_date) && formatDateBr(t(p.birth_date))],
        ["Telefone", telefoneBr(t(p.phone))],
        ["E-mail", t(p.email)],
        ["Endereço", [end.street, end.number, end.complement, end.neighborhood, end.city, end.state, end.cep].filter(Boolean).join(", ")],
        ["Responsável", responsavelDe(resp)],
        ["Alergias", t(p.allergies)],
      ],
    },
    ...itens("Alergias registradas", lista("alergias_estruturadas").map((a) => [t(a.substance), t(a.reaction)].filter(Boolean).join(": "))),
    ...itens("Medicamentos em uso", lista("medicamentos_estruturados").map((m) => [t(m.name), t(m.dosage), t(m.frequency)].filter(Boolean).join(", "))),
    ...itens("Problemas de saúde", lista("problemas").map((x) => [t(x.cid_code), t(x.label)].filter(Boolean).join(" - "))),
  ];

  for (const f of fichas) {
    const a = json<Record<string, string>>(f.anamnese_json, {});
    blocos.push(
      { tipo: "subtitulo", texto: "Ficha de atendimento particular" },
      { tipo: "campos", itens: [["Valor da sessão", formatCurrency(Number(f.session_price_cents))], ["Horário", t(f.default_time)]] },
      ...itens("Queixa principal", [a.queixa].filter(Boolean)),
      ...itens("Histórico", [a.historico].filter(Boolean)),
      ...itens("Medicações", [a.medicacoes].filter(Boolean)),
      ...itens("Observações", [a.observacoes].filter(Boolean)),
      ...itens("Materiais planejados", [t(f.materials_plan)].filter(Boolean)),
    );
  }

  const consultas = lista("consultas");
  blocos.push(
    { tipo: "subtitulo", texto: `Consultas e sessões (${consultas.length})` },
    {
      tipo: "tabela",
      colunas: [
        { titulo: "Data", peso: 16 },
        { titulo: "Horário", peso: 12 },
        { titulo: "Atendimento", peso: 48 },
        { titulo: "Situação", peso: 20 },
      ],
      linhas: consultas.map((c) => [formatDateBr(t(c.starts_at)), t(c.starts_at).slice(11, 16), t(c.title), STATUS_SESSAO[t(c.status) as SessaoParticular["status"]] || t(c.status)]),
      vazio: "Nenhuma consulta registrada.",
    },
    { tipo: "subtitulo", texto: `Prontuário (${finalizadas.length})` },
  );
  if (!finalizadas.length) blocos.push({ tipo: "texto", texto: "Nenhum registro finalizado." });
  for (const n of finalizadas) {
    const receita = json<Record<string, string>[]>(n.prescription_json, []).map((r) => [r.medication, r.concentration, r.dosage, r.frequency, r.duration].filter(Boolean).join(", "));
    const partes = [
      t(n.content),
      t(n.subjective) && `Subjetivo: ${t(n.subjective)}`,
      t(n.objective) && `Objetivo: ${t(n.objective)}`,
      t(n.assessment) && `Avaliação: ${t(n.assessment)}`,
      t(n.plan) && `Plano: ${t(n.plan)}`,
      t(n.cid_code) && `CID: ${t(n.cid_code)} ${t(n.cid_label)}`,
      receita.length ? `Prescrição: ${receita.join("; ")}` : "",
    ].filter(Boolean);
    blocos.push({
      tipo: "registro",
      titulo: `${diaDoInstante(quando(n))} · ${t(n.title) || (n.note_type === "amendment" ? "Correção" : "Evolução")}`,
      detalhe: t(n.author_name) && `Registrado por ${t(n.author_name)}`,
      texto: partes.join("\n") || "Registro de ficha específica: veja o arquivo completo.",
    });
  }

  const arquivos = [...lista("exames").map((e) => `Exame: ${t(e.name)} (${diaDoInstante(t(e.requested_at))})`), ...lista("anexos").map((a) => `Anexo: ${t(a.title) || t(a.file_name)} (${diaDoInstante(t(a.created_at))})`)];
  blocos.push(...itens("Exames e arquivos guardados", arquivos));
  blocos.push(
    ...itens(
      "Consentimentos",
      lista("consentimentos").map((c) => `${t(c.category)}: ${t(c.status)} em ${diaDoInstante(t(c.recorded_at))}`),
    ),
  );
  const pagamentos = lista("pagamentos");
  if (pagamentos.length) {
    blocos.push(
      { tipo: "subtitulo", texto: "Pagamentos" },
      {
        tipo: "tabela",
        colunas: [
          { titulo: "Data", peso: 16 },
          { titulo: "Descrição", peso: 46 },
          { titulo: "Situação", peso: 16 },
          { titulo: "Valor", peso: 18, direita: true },
        ],
        linhas: pagamentos.map((x) => [diaDoInstante(t(x.paid_at) || t(x.created_at)), t(x.description), FORMAS_STATUS[t(x.status)] || t(x.status), formatCurrency(Number(x.amount_cents))]),
      },
    );
  }
  const fora = [
    rascunhos ? `${rascunhos} ${rascunhos === 1 ? "registro ainda em rascunho" : "registros ainda em rascunho"}` : "",
    mensagens ? `${mensagens} ${mensagens === 1 ? "mensagem" : "mensagens"} de WhatsApp` : "",
  ].filter(Boolean);
  blocos.push({
    tipo: "texto",
    rotulo: "Sobre esta cópia",
    texto: `Dados pessoais que a clínica guarda sobre o paciente (LGPD, art. 18).${fora.length ? ` Também existem no sistema: ${fora.join(" e ")}.` : ""} O arquivo completo, com todos os campos, pode ser pedido em formato digital (JSON). Exames e anexos aparecem aqui só pelo nome: peça a cópia deles à clínica.`,
  });
  return { titulo: "Dados do paciente", sub: "Cópia dos dados pessoais (LGPD)", blocos };
}
