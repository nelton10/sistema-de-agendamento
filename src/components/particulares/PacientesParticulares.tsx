import React, { useEffect, useMemo, useState } from "react";
import { CalendarPlus, FileDown, Loader2, Plus, Save, Search, UserPlus } from "lucide-react";
import { api, ApiError, formatDateBr, type AnamneseParticular, type FichaParticular, type FichaParticularInput, type PatientListItem } from "../../lib/api";
import { hojeBr, mesPorExtenso } from "../../lib/datas";
import { cpfBr, pdfAnamnese, telefoneBr } from "../../lib/documentos-pdf";
import { reaisToCents } from "../../lib/money";
import { baixarPdf } from "../../lib/pdfTimbrado";
import { AnexosPanel } from "../AnexosPanel";
import { Aviso, Campo, erroDe, type PainelProps } from "./comum";

const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const ANAMNESE_VAZIA: AnamneseParticular = { queixa: "", historico: "", medicacoes: "", observacoes: "" };
const PERGUNTAS: { campo: keyof AnamneseParticular; rotulo: string }[] = [
  { campo: "queixa", rotulo: "Queixa principal" },
  { campo: "historico", rotulo: "Histórico" },
  { campo: "medicacoes", rotulo: "Medicações em uso" },
  { campo: "observacoes", rotulo: "Observações" },
];
const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

interface Props extends PainelProps {
  aberto: string;
  onAbrir: (id: string) => void;
  onMudou: () => Promise<void>;
  /** Avisa a tela que há ficha sem salvar, para perguntar antes de sair. */
  onSujo: (v: boolean) => void;
  podeSair: () => boolean;
}

export const PacientesParticulares: React.FC<Props> = ({ aberto, onAbrir, onMudou, onSujo, podeSair, ...p }) => {
  const [busca, setBusca] = useState("");
  const [novo, setNovo] = useState(false);
  const q = semAcento(busca.trim());
  const lista = p.fichas.filter((f) => !q || semAcento(f.name).includes(q) || (/\d{3}/.test(q) && f.phone.includes(q.replace(/\D/g, ""))));
  const ficha = novo ? null : p.fichas.find((f) => f.id === aberto) || p.fichas[0] || null;

  const abrir = (id: string) => {
    if (!podeSair()) return;
    onSujo(false);
    setNovo(false);
    onAbrir(id);
  };
  const aoSalvar = async (f: FichaParticular) => {
    onSujo(false);
    await onMudou();
    setNovo(false);
    onAbrir(f.id);
  };

  return (
    <div className="part-duas">
      <div className="part-coluna">
        <section className="panel panel-compact">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (!podeSair()) return;
              onSujo(false);
              setNovo(true);
            }}
          >
            <Plus size={16} /> Novo paciente
          </button>
          {p.fichas.length > 6 && (
            <label className="at-search">
              <Search size={16} aria-hidden="true" />
              <input className="input" value={busca} aria-label="Buscar paciente particular" placeholder="Nome ou telefone" onChange={(e) => setBusca(e.target.value)} />
            </label>
          )}
          {lista.length ? (
            <ul className="part-lista">
              {lista.map((f) => (
                <li key={f.id}>
                  <button type="button" className={ficha?.id === f.id ? "is-active" : ""} aria-pressed={ficha?.id === f.id} onClick={() => abrir(f.id)}>
                    <span className="part-cresce">
                      <strong>{f.name}</strong>
                      <small>
                        {f.weeklyDays.map((d) => DIAS[d]).join(", ") || "Sem dia fixo"}
                        {f.defaultTime && ` às ${f.defaultTime}`}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="part-vazio">{q ? "Ninguém com esse nome." : "Nenhum paciente particular ainda."}</p>
          )}
        </section>
      </div>
      <div className="part-coluna">
        {!ficha && <JaCadastrado fichas={p.fichas} onEscolhido={aoSalvar} />}
        <Ficha key={ficha?.id || "novo"} ficha={ficha} {...p} onSalva={aoSalvar} onSujo={onSujo} onMudou={onMudou} />
        {ficha && p.pode.clinico && (
          <section className="panel">
            <h2 className="panel-title">Documentos</h2>
            <AnexosPanel key={ficha.id} patientId={ficha.id} canDeleteAll={p.pode.gestao} />
          </section>
        )}
      </div>
    </div>
  );
};

/** Paciente que a clínica já atende: usa o mesmo cadastro em vez de criar outro. */
const JaCadastrado: React.FC<{ fichas: FichaParticular[]; onEscolhido: (f: FichaParticular) => Promise<void> }> = ({ fichas, onEscolhido }) => {
  const [q, setQ] = useState("");
  const [achados, setAchados] = useState<PatientListItem[] | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (q.trim().length < 3) {
      setAchados(null);
      return;
    }
    let vivo = true;
    const t = window.setTimeout(async () => {
      try {
        const r = await api.admin.listPatients({ q: q.trim(), limit: 8 });
        if (vivo) setAchados((r as { patients: PatientListItem[] }).patients);
      } catch (e) {
        if (vivo) setErro(erroDe(e, "Não deu para buscar."));
      }
    }, 300);
    return () => {
      vivo = false;
      window.clearTimeout(t);
    };
  }, [q]);

  const usar = async (id: string) => {
    try {
      const jaTem = fichas.find((f) => f.id === id);
      await onEscolhido(jaTem || (await api.particulares.criar({ patientId: id })).patient);
    } catch (e) {
      setErro(erroDe(e, "Não deu para usar este cadastro."));
    }
  };

  return (
    <section className="panel panel-compact">
      <Campo rotulo="Já é paciente da clínica? Busque o cadastro" dica="Se não for, preencha a ficha abaixo.">
        <input className="input" value={q} placeholder="Nome, telefone ou CPF" onChange={(e) => setQ(e.target.value)} />
      </Campo>
      {achados && (
        <ul className="at-results">
          {achados.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => void usar(a.id)}>
                <span>{a.name}</span>
                <span className="mono">{telefoneBr(a.phone)}</span>
              </button>
            </li>
          ))}
          {!achados.length && <li className="part-vazio">Ninguém encontrado no cadastro.</li>}
        </ul>
      )}
      {erro && <Aviso tipo="err">{erro}</Aviso>}
    </section>
  );
};

interface Form {
  name: string;
  phone: string;
  cpf: string;
  birthDate: string;
  email: string;
  respNome: string;
  respParentesco: string;
  respFone: string;
  professionalId: string;
  valor: string;
  durationMin: string;
  weeklyDays: number[];
  defaultTime: string;
  materialsPlan: string;
  anamnese: AnamneseParticular;
}

const formDe = (f: FichaParticular | null, eu: string): Form => ({
  name: f?.name || "",
  phone: telefoneBr(f?.phone),
  cpf: cpfBr(f?.cpf),
  birthDate: f?.birthDate || "",
  email: f?.email || "",
  respNome: f?.responsible.name || "",
  respParentesco: f?.responsible.relationship || "",
  respFone: telefoneBr(f?.responsible.phone),
  professionalId: f ? f.professionalId : eu,
  valor: f?.sessionPriceCents ? (f.sessionPriceCents / 100).toFixed(2).replace(".", ",") : "",
  durationMin: String(f?.durationMin || 50),
  weeklyDays: f?.weeklyDays || [],
  defaultTime: f?.defaultTime || "",
  materialsPlan: f?.materialsPlan || "",
  anamnese: { ...ANAMNESE_VAZIA, ...f?.anamnese },
});

const Ficha: React.FC<
  PainelProps & { ficha: FichaParticular | null; onSalva: (f: FichaParticular) => Promise<void>; onSujo: (v: boolean) => void; onMudou: () => Promise<void> }
> = ({ ficha, profissionais, eu, pode, onSalva, onSujo, onMudou }) => {
  const inicial = useMemo(() => formDe(ficha, eu.professionalId), [ficha, eu.professionalId]);
  const [f, setF] = useState(inicial);
  const [busy, setBusy] = useState("");
  const [aviso, setAviso] = useState<{ tipo: "ok" | "err"; texto: string } | null>(null);
  const [geracao, setGeracao] = useState<{ tipo: "ok" | "err"; texto: string } | null>(null);
  const [mesmoFone, setMesmoFone] = useState<{ id: string; name: string } | null>(null);
  const [mes, setMes] = useState(hojeBr().slice(0, 7));
  const sujo = JSON.stringify(f) !== JSON.stringify(inicial);

  useEffect(() => setF(inicial), [inicial]);
  useEffect(() => onSujo(sujo), [sujo, onSujo]);

  const mudar = (v: Partial<Form>) => {
    setF((a) => ({ ...a, ...v }));
    setAviso(null);
    setGeracao(null);
    setMesmoFone(null);
  };
  const falhou = (e: unknown, padrao: string) => setAviso({ tipo: "err", texto: erroDe(e, padrao) });

  const corpo = (): FichaParticularInput => ({
    name: f.name,
    phone: f.phone,
    cpf: f.cpf,
    birthDate: f.birthDate,
    email: f.email,
    responsible: { name: f.respNome, relationship: f.respParentesco, phone: f.respFone },
    professionalId: f.professionalId,
    durationMin: Number(f.durationMin) || 50,
    weeklyDays: f.weeklyDays,
    defaultTime: f.defaultTime,
    ...(pode.dinheiro ? { sessionPriceCents: reaisToCents(f.valor) } : {}),
    ...(pode.clinico ? { materialsPlan: f.materialsPlan, anamnese: f.anamnese } : {}),
  });

  const salvar = async (extra: { patientId?: string; samePhoneOk?: boolean } = {}) => {
    setBusy("salvar");
    setAviso(null);
    try {
      let r: { patient: FichaParticular };
      if (ficha) r = await api.particulares.salvar(ficha.id, corpo());
      else if (extra.patientId) {
        // Nome, telefone e documento ficam como estão no cadastro que já existe.
        const { name, phone, cpf, birthDate, email, responsible, ...particular } = corpo();
        void [name, phone, cpf, birthDate, email, responsible];
        r = await api.particulares.criar({ ...particular, patientId: extra.patientId });
      } else r = await api.particulares.criar({ ...corpo(), ...extra });
      setMesmoFone(null);
      await onSalva(r.patient);
      setAviso({ tipo: "ok", texto: "Ficha salva." });
    } catch (e) {
      const existente = e instanceof ApiError && e.code === "PHONE_IN_USE" ? (e.details as { existing?: { id: string; name: string } })?.existing : null;
      if (existente) setMesmoFone(existente);
      else falhou(e, "Não deu para salvar.");
    } finally {
      setBusy("");
    }
  };

  const gerar = async () => {
    if (!ficha) return;
    setBusy("gerar");
    setGeracao(null);
    try {
      const r = await api.particulares.gerarMes(ficha.id, mes);
      const n = r.created.length;
      const feito = n ? `${n} ${n === 1 ? "sessão marcada" : "sessões marcadas"} em ${mesPorExtenso(mes).toLowerCase()}.` : "Nenhuma sessão nova foi marcada.";
      const fora = r.skipped.length ? ` Ficaram de fora: ${r.skipped.map((s) => `${formatDateBr(s.date).slice(0, 5)} (${s.reason})`).join("; ")}.` : "";
      setGeracao({ tipo: n ? "ok" : "err", texto: feito + fora });
    } catch (e) {
      setGeracao({ tipo: "err", texto: erroDe(e, "Não deu para gerar o mês.") });
    } finally {
      setBusy("");
    }
  };

  const pdf = async () => {
    if (!ficha) return;
    setBusy("pdf");
    try {
      await baixarPdf(`anamnese-${ficha.name}`, pdfAnamnese(ficha), ficha.professionalId);
    } catch (e) {
      falhou(e, "Não deu para gerar o PDF.");
    } finally {
      setBusy("");
    }
  };

  const tirar = async () => {
    if (!ficha || !window.confirm(`Tirar ${ficha.name} da lista de Particulares?\n\nO cadastro, as sessões e o prontuário continuam no sistema. Para voltar, use Novo paciente e busque pelo nome.`)) return;
    try {
      await api.particulares.tirar(ficha.id);
      onSujo(false);
      await onMudou();
    } catch (e) {
      falhou(e, "Não deu para tirar da lista.");
    }
  };

  const texto = (campo: "name" | "phone" | "cpf" | "birthDate" | "email" | "respNome" | "respParentesco" | "respFone" | "defaultTime" | "valor" | "durationMin", extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className="input" value={f[campo]} onChange={(e) => mudar({ [campo]: e.target.value })} {...extra} />
  );

  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault();
        void salvar();
      }}
    >
      <div className="panel-head">
        <h2 className="panel-title">{ficha ? ficha.name : "Novo paciente particular"}</h2>
        {ficha && pode.clinico && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy) || sujo} title={sujo ? "Salve a ficha antes de gerar o PDF" : undefined} onClick={() => void pdf()}>
            {busy === "pdf" ? <Loader2 size={14} className="wa-spin" /> : <FileDown size={14} />} PDF da anamnese
          </button>
        )}
      </div>

      <div className="part-campos">
        <Campo rotulo="Nome completo">{texto("name", { required: true, maxLength: 140 })}</Campo>
        <Campo rotulo="Telefone / WhatsApp">{texto("phone", { required: true, inputMode: "tel", placeholder: "(00) 00000-0000" })}</Campo>
        <Campo rotulo="CPF">{texto("cpf", { inputMode: "numeric" })}</Campo>
        <Campo rotulo="Nascimento">{texto("birthDate", { type: "date", max: hojeBr() })}</Campo>
        <Campo rotulo="E-mail">{texto("email", { type: "email" })}</Campo>
      </div>
      <div className="part-campos">
        <Campo rotulo="Responsável">{texto("respNome", { maxLength: 140 })}</Campo>
        <Campo rotulo="Parentesco">{texto("respParentesco", { maxLength: 80, placeholder: "Mãe, pai, avó…" })}</Campo>
        <Campo rotulo="Telefone do responsável">{texto("respFone", { inputMode: "tel" })}</Campo>
      </div>

      <section className="part-bloco">
        <h3>Sessões</h3>
        <div className="part-campos">
          <Campo rotulo="Quem atende">
            <select className="select" value={f.professionalId} onChange={(e) => mudar({ professionalId: e.target.value })}>
              <option value="">Escolha…</option>
              {profissionais.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </Campo>
          {pode.dinheiro && <Campo rotulo="Valor da sessão (R$)">{texto("valor", { inputMode: "decimal", placeholder: "0,00" })}</Campo>}
          <Campo rotulo="Duração (minutos)">{texto("durationMin", { type: "number", min: 10, max: 480 })}</Campo>
          <Campo rotulo="Horário fixo">{texto("defaultTime", { type: "time" })}</Campo>
        </div>
        <div className="field">
          <span className="field-label" id="part-dias">
            Dias da semana
          </span>
          <div className="part-linha" role="group" aria-labelledby="part-dias">
            {DIAS.map((d, i) => {
              const on = f.weeklyDays.includes(i);
              return (
                <button key={d} type="button" className={`btn btn-sm ${on ? "btn-primary" : "btn-secondary"}`} aria-pressed={on} onClick={() => mudar({ weeklyDays: on ? f.weeklyDays.filter((x) => x !== i) : [...f.weeklyDays, i].sort() })}>
                  {d}
                </button>
              );
            })}
          </div>
        </div>
        {ficha && (
          <div className="part-gerar">
            <Campo rotulo="Marcar o mês inteiro nesses dias">
              <input className="input" type="month" min={hojeBr().slice(0, 7)} value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
            </Campo>
            <button type="button" className="btn btn-secondary" disabled={Boolean(busy) || sujo} onClick={() => void gerar()}>
              {busy === "gerar" ? <Loader2 size={16} className="wa-spin" /> : <CalendarPlus size={16} />} Gerar agenda do mês
            </button>
            {sujo && <span className="field-hint">Salve a ficha antes.</span>}
          </div>
        )}
        {geracao && <Aviso tipo={geracao.tipo}>{geracao.texto}</Aviso>}
      </section>

      {pode.clinico && (
        <section className="part-bloco">
          <h3>Anamnese</h3>
          <div className="part-textos">
            {PERGUNTAS.map(({ campo, rotulo }) => (
              <Campo key={campo} rotulo={rotulo}>
                <textarea className="textarea" rows={4} maxLength={8000} value={f.anamnese[campo]} onChange={(e) => mudar({ anamnese: { ...f.anamnese, [campo]: e.target.value } })} />
              </Campo>
            ))}
          </div>
          <Campo rotulo="Materiais que vai usar" dica="Entra sozinho em cada sessão nova e pode ser mudado no dia.">
            <input className="input" maxLength={1000} value={f.materialsPlan} onChange={(e) => mudar({ materialsPlan: e.target.value })} />
          </Campo>
        </section>
      )}

      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      {mesmoFone && (
        <div className="wa-banner part-pergunta" role="alert">
          <span>
            Este telefone já é de <strong>{mesmoFone.name}</strong>. É a mesma pessoa?
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void salvar({ patientId: mesmoFone.id })}>
            Sim, usar o cadastro
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void salvar({ samePhoneOk: true })}>
            <UserPlus size={14} /> Não, cadastrar outra
          </button>
        </div>
      )}
      <div className="part-linha part-fim">
        {ficha && pode.dinheiro && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void tirar()}>
            Tirar da lista
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={Boolean(busy) || !sujo}>
          {busy === "salvar" ? <Loader2 size={16} className="wa-spin" /> : <Save size={16} />} {ficha ? "Salvar ficha" : "Cadastrar"}
        </button>
      </div>
    </form>
  );
};
