import React, { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Loader2, LogIn, Plus, Wallet, XCircle } from "lucide-react";
import { api, formatCurrency, formatDateBr, type SessaoParticular } from "../../lib/api";
import { diaPorExtenso, hojeBr, somarDias } from "../../lib/datas";
import { telefoneBr } from "../../lib/documentos-pdf";
import { reaisToCents } from "../../lib/money";
import { ReceberComo } from "../FormaPagamento";
import { Evolucao } from "./Evolucao";
import { Aviso, Campo, erroDe, profissionaisQueMarca, Situacao, type PainelProps, type Pendente } from "./comum";

export const AgendaDoDia: React.FC<PainelProps & { dia: string; onDia: (d: string) => void; pendente: Pendente }> = ({ dia, onDia, pendente, ...p }) => {
  const [sessoes, setSessoes] = useState<SessaoParticular[] | null>(null);
  const [aberta, setAberta] = useState("");
  const [erro, setErro] = useState("");
  const pedido = useRef(0);

  const carregar = useCallback(async () => {
    const n = (pedido.current += 1);
    try {
      const r = await api.particulares.sessoes({ from: dia });
      if (n !== pedido.current) return;
      setSessoes(r.sessions);
      setErro("");
    } catch (e) {
      if (n !== pedido.current) return;
      setSessoes([]);
      setErro(erroDe(e, "Não foi possível carregar as sessões."));
    }
  }, [dia]);

  useEffect(() => {
    setSessoes(null);
    setAberta("");
    void carregar();
  }, [carregar]);

  const atual = sessoes?.find((s) => s.id === aberta) || sessoes?.[0] || null;

  const abrir = async (id: string) => {
    if (id === atual?.id) return;
    if (pendente.current) {
      if (!(await pendente.current())) return;
      await carregar();
    }
    setAberta(id);
  };
  const irPara = async (d: string) => {
    if (pendente.current && !(await pendente.current())) return;
    onDia(d);
  };

  return (
    <div className="part-duas part-agenda">
      <div className="part-coluna">
        <section className="panel panel-compact">
          <div className="part-dia">
            <button type="button" className="pulso-icon-btn" aria-label="Dia anterior" onClick={() => void irPara(somarDias(dia, -1))}>
              <ChevronLeft size={18} />
            </button>
            <input className="input" type="date" aria-label="Dia" value={dia} onChange={(e) => e.target.value && void irPara(e.target.value)} />
            <button type="button" className="pulso-icon-btn" aria-label="Próximo dia" onClick={() => void irPara(somarDias(dia, 1))}>
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="part-linha">
            <strong className="part-cresce">{diaPorExtenso(dia)}</strong>
            {dia !== hojeBr() && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void irPara(hojeBr())}>
                Hoje
              </button>
            )}
          </div>
          {erro && <Aviso tipo="err">{erro}</Aviso>}
          {sessoes === null ? (
            <p className="part-vazio">
              <Loader2 size={14} className="wa-spin" /> Carregando…
            </p>
          ) : sessoes.length === 0 ? (
            <p className="part-vazio">Nenhuma sessão particular neste dia.</p>
          ) : (
            <ul className="part-lista">
              {sessoes.map((s) => (
                <li key={s.id}>
                  <button type="button" className={atual?.id === s.id ? "is-active" : ""} aria-pressed={atual?.id === s.id} onClick={() => void abrir(s.id)}>
                    <span className="part-hora">{s.time}</span>
                    <span className="part-cresce">
                      <strong>{s.patientName}</strong>
                      <small>{s.professionalName}</small>
                    </span>
                    <Situacao status={s.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <MarcarSessao
          {...p}
          dia={dia}
          onMarcada={async (id) => {
            if (pendente.current && !(await pendente.current())) return;
            await carregar();
            setAberta(id);
          }}
        />
      </div>

      {atual ? (
        <Sessao key={atual.id} sessao={atual} {...p} pendente={pendente} onMudou={carregar} />
      ) : (
        <section className="panel part-vazio-grande">
          <CalendarClock size={28} aria-hidden="true" />
          <p>{p.fichas.length ? "Marque uma sessão ao lado ou gere o mês inteiro em Pacientes e anamnese." : "Cadastre o primeiro paciente em Pacientes e anamnese para começar."}</p>
        </section>
      )}
    </div>
  );
};

const MarcarSessao: React.FC<PainelProps & { dia: string; onMarcada: (id: string) => Promise<void> }> = ({ dia, onMarcada, ...p }) => {
  const profs = profissionaisQueMarca(p);
  const [paciente, setPaciente] = useState("");
  const [prof, setProf] = useState("");
  const [hora, setHora] = useState("");
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState("");
  const ficha = p.fichas.find((f) => f.id === paciente);

  const escolher = (id: string) => {
    const f = p.fichas.find((x) => x.id === id);
    setPaciente(id);
    setErro("");
    setProf(profs.some((x) => x.id === f?.professionalId) ? f!.professionalId : profs.length === 1 ? profs[0].id : "");
    setHora(f?.defaultTime || "");
  };

  const marcar = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErro("");
    try {
      const r = await api.particulares.marcar({ patientId: paciente, professionalId: prof, date: dia, time: hora });
      escolher("");
      await onMarcada(r.session.id);
    } catch (err) {
      setErro(erroDe(err, "Não deu para marcar."));
    } finally {
      setBusy(false);
    }
  };

  if (!p.fichas.length) return null;
  return (
    <form className="panel panel-compact" onSubmit={(e) => void marcar(e)}>
      <strong>Marcar sessão em {formatDateBr(dia)}</strong>
      <Campo rotulo="Paciente">
        <select className="select" required value={paciente} onChange={(e) => escolher(e.target.value)}>
          <option value="">Escolha…</option>
          {p.fichas.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </Campo>
      <div className="at-two">
        <Campo rotulo="Profissional">
          <select className="select" required value={prof} onChange={(e) => setProf(e.target.value)}>
            <option value="">Escolha…</option>
            {profs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Horário">
          <input className="input" type="time" required value={hora} onChange={(e) => setHora(e.target.value)} />
        </Campo>
      </div>
      {ficha && (
        <p className="field-hint">
          {ficha.durationMin} minutos
          {ficha.sessionPriceCents !== null && ` · ${formatCurrency(ficha.sessionPriceCents)}`}
        </p>
      )}
      {erro && <Aviso tipo="err">{erro}</Aviso>}
      <button type="submit" className="btn btn-primary" disabled={busy || !paciente || !prof || !hora}>
        {busy ? <Loader2 size={16} className="wa-spin" /> : <Plus size={16} />} Marcar
      </button>
    </form>
  );
};

const Sessao: React.FC<PainelProps & { sessao: SessaoParticular; pendente: Pendente; onMudou: () => Promise<void> }> = ({ sessao: s, pendente, onMudou, ...p }) => {
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState("");
  const [recebendo, setRecebendo] = useState(false);
  const [alterando, setAlterando] = useState(false);
  const [materiais, setMateriais] = useState(s.materials || "");
  const falta = Math.max(0, (s.priceCents || 0) - (s.paidCents || 0));
  const futura = s.date > hojeBr();
  const minha = p.pode.dinheiro || s.professionalId === p.eu.professionalId;

  const mudar = async (corpo: Parameters<typeof api.particulares.mudar>[1]) => {
    setBusy(true);
    setErro("");
    try {
      await api.particulares.mudar(s.id, corpo);
      await onMudou();
      return true;
    } catch (e) {
      setErro(erroDe(e, "Não deu para salvar."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const botao = (status: SessaoParticular["status"], rotulo: string, icone: React.ReactNode) => {
    const on = s.status === status;
    return (
      <button type="button" className={`btn btn-sm ${on ? "btn-primary" : "btn-secondary"}`} aria-pressed={on} disabled={busy || futura} onClick={() => void mudar({ status: on ? "scheduled" : status })}>
        {icone} {rotulo}
      </button>
    );
  };

  return (
    <section className="panel part-sessao">
      <div className="panel-head">
        <div>
          <h2 className="panel-title">{s.patientName}</h2>
          <p className="panel-sub">
            {s.time} às {s.endTime} · {s.professionalName}
            {s.patientPhone && ` · ${telefoneBr(s.patientPhone)}`}
          </p>
        </div>
        <Situacao status={s.status} />
      </div>

      <div className="part-linha">
        {botao("waiting", "Compareceu", <LogIn size={14} />)}
        {botao("completed", "Realizada", <CheckCircle2 size={14} />)}
        {botao("no_show", "Faltou", <XCircle size={14} />)}
        {minha && (
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={alterando} onClick={() => setAlterando(!alterando)}>
            {p.pode.dinheiro ? "Remarcar ou mudar valor" : "Remarcar"}
          </button>
        )}
      </div>
      {futura && <p className="field-hint">A presença é marcada a partir do dia da sessão.</p>}
      {erro && <Aviso tipo="err">{erro}</Aviso>}
      {alterando && <Alterar {...p} sessao={s} busy={busy} onSalvar={async (c) => (await mudar(c)) && setAlterando(false)} />}

      {p.pode.dinheiro && (
        <div className="part-dinheiro">
          <span className="part-cresce">
            <small>Valor da sessão</small>
            <strong>{formatCurrency(s.priceCents)}</strong>
          </span>
          {falta === 0 && (s.priceCents || 0) > 0 ? (
            <span className="badge badge-ok">Pago</span>
          ) : falta > 0 ? (
            <>
              {(s.paidCents || 0) > 0 && <span className="badge badge-warn">Falta {formatCurrency(falta)}</span>}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setRecebendo(true)}>
                <Wallet size={14} /> Receber
              </button>
            </>
          ) : (
            <span className="badge badge-neutral">Sem cobrança</span>
          )}
        </div>
      )}

      {p.pode.clinico && (
        <>
          <Campo rotulo="Materiais usados na sessão">
            <input
              className="input"
              value={materiais}
              maxLength={1000}
              placeholder="Jogos, pranchas, exercícios…"
              onChange={(e) => setMateriais(e.target.value)}
              onBlur={() => materiais !== (s.materials || "") && void mudar({ materials: materiais })}
            />
          </Campo>
          <Evolucao sessao={s} pendente={pendente} onMudou={onMudou} />
        </>
      )}

      {recebendo && (
        <ReceberComo
          titulo={`${s.patientName}, sessão de ${formatDateBr(s.date)}`}
          valorCents={falta}
          onFechar={() => setRecebendo(false)}
          onConfirmar={async (method) => {
            try {
              await api.fila.pagamento(s.id, { method, amountCents: falta });
              await onMudou();
            } catch (e) {
              setErro(erroDe(e, "Não deu para registrar o recebimento."));
            }
            setRecebendo(false);
          }}
        />
      )}
    </section>
  );
};

const Alterar: React.FC<PainelProps & { sessao: SessaoParticular; busy: boolean; onSalvar: (c: Parameters<typeof api.particulares.mudar>[1]) => Promise<unknown> }> = ({ sessao: s, busy, onSalvar, ...p }) => {
  const profs = profissionaisQueMarca(p);
  const valorAtual = ((s.priceCents || 0) / 100).toFixed(2).replace(".", ",");
  const [f, setF] = useState({ date: s.date, time: s.time, professionalId: s.professionalId, valor: valorAtual });
  const fechada = s.status === "completed";

  const salvar = () => {
    const c: Parameters<typeof api.particulares.mudar>[1] = {};
    if (f.date !== s.date) c.date = f.date;
    if (f.time !== s.time) c.time = f.time;
    if (f.professionalId !== s.professionalId) c.professionalId = f.professionalId;
    if (p.pode.dinheiro && f.valor !== valorAtual) c.priceCents = reaisToCents(f.valor);
    void onSalvar(c);
  };

  return (
    <div className="part-alterar">
      <div className="part-campos">
        <Campo rotulo="Dia">
          <input className="input" type="date" disabled={fechada} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Campo>
        <Campo rotulo="Horário">
          <input className="input" type="time" disabled={fechada} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} />
        </Campo>
        <Campo rotulo="Profissional">
          <select className="select" disabled={fechada} value={f.professionalId} onChange={(e) => setF({ ...f, professionalId: e.target.value })}>
            {!profs.some((x) => x.id === s.professionalId) && <option value={s.professionalId}>{s.professionalName}</option>}
            {profs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Campo>
        {p.pode.dinheiro && (
          <Campo rotulo="Valor (R$)">
            <input className="input" inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />
          </Campo>
        )}
      </div>
      <div className="part-linha part-fim">
        {!fechada && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={busy}
            onClick={() => window.confirm(`Cancelar a sessão de ${s.patientName} em ${formatDateBr(s.date)} às ${s.time}?`) && void onSalvar({ status: "cancelled" })}
          >
            Cancelar sessão
          </button>
        )}
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !f.date || !f.time} onClick={salvar}>
          Salvar
        </button>
      </div>
    </div>
  );
};
