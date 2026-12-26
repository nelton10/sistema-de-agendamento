import React, { useCallback, useEffect, useRef, useState } from "react";
import { FileDown, Loader2, Wallet } from "lucide-react";
import { api, formatCurrency, formatDateBr, type SessaoParticular } from "../../lib/api";
import { hojeBr, ultimoDia } from "../../lib/datas";
import { compareceu, pdfEvolucoes, pdfExtrato, totaisDoMes } from "../../lib/documentos-pdf";
import { baixarPdf } from "../../lib/pdfTimbrado";
import { ReceberComo } from "../FormaPagamento";
import { Aviso, Campo, erroDe, Situacao, type PainelProps } from "./comum";

export const ExtratoDoMes: React.FC<PainelProps & { aberto: string; onAbrir: (id: string) => void }> = ({ fichas, pode, aberto, onAbrir }) => {
  const [mes, setMes] = useState(hojeBr().slice(0, 7));
  const [sessoes, setSessoes] = useState<SessaoParticular[] | null>(null);
  const [erro, setErro] = useState("");
  const [busy, setBusy] = useState("");
  const [recebendo, setRecebendo] = useState<SessaoParticular | null>(null);
  const pedido = useRef(0);
  const ficha = fichas.find((f) => f.id === aberto) || fichas[0];
  const id = ficha?.id || "";

  const carregar = useCallback(async () => {
    if (!id) return;
    const n = (pedido.current += 1);
    try {
      const r = await api.particulares.sessoes({ from: `${mes}-01`, to: ultimoDia(mes), patientId: id });
      if (n !== pedido.current) return;
      setSessoes(r.sessions);
      setErro("");
    } catch (e) {
      if (n !== pedido.current) return;
      setSessoes([]);
      setErro(erroDe(e, "Não foi possível carregar o mês."));
    }
  }, [id, mes]);

  useEffect(() => {
    setSessoes(null);
    void carregar();
  }, [carregar]);

  if (!ficha) return <section className="panel part-vazio-grande">Cadastre um paciente para ver o extrato.</section>;

  const lista = sessoes || [];
  const t = totaisDoMes(lista);
  const evolucoes = lista.flatMap((s) => s.evolucoes || []);
  const prontas = evolucoes.filter((e) => !e.draft && !e.amendment).length;
  const rascunhos = evolucoes.filter((e) => e.draft).length;

  const pdf = async (qual: "extrato" | "evolucoes") => {
    setBusy(qual);
    setErro("");
    try {
      await baixarPdf(`${qual}-${ficha.name}-${mes}`, qual === "extrato" ? pdfExtrato(ficha, mes, lista) : pdfEvolucoes(ficha, mes, lista), ficha.professionalId);
    } catch (e) {
      setErro(erroDe(e, "Não deu para gerar o PDF."));
    } finally {
      setBusy("");
    }
  };
  const icone = (qual: string) => (busy === qual ? <Loader2 size={16} className="wa-spin" /> : <FileDown size={16} />);

  return (
    <section className="panel">
      <div className="part-gerar">
        <Campo rotulo="Paciente">
          <select className="select" value={ficha.id} onChange={(e) => onAbrir(e.target.value)}>
            {fichas.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Mês">
          <input className="input" type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
        </Campo>
        {pode.dinheiro && (
          <button type="button" className="btn btn-primary" disabled={Boolean(busy) || !lista.length} onClick={() => void pdf("extrato")}>
            {icone("extrato")} Extrato em PDF
          </button>
        )}
        {pode.clinico && (
          <button type="button" className="btn btn-secondary" disabled={Boolean(busy) || !prontas} onClick={() => void pdf("evolucoes")}>
            {icone("evolucoes")} Evoluções em PDF
          </button>
        )}
      </div>

      {erro && <Aviso tipo="err">{erro}</Aviso>}

      <dl className="part-totais">
        <div>
          <dt>Sessões realizadas</dt>
          <dd>{t.feitas}</dd>
        </div>
        <div>
          <dt>Faltas</dt>
          <dd>{t.faltas}</dd>
        </div>
        {pode.dinheiro && (
          <>
            <div>
              <dt>Total das sessões</dt>
              <dd>{formatCurrency(t.cobrado)}</dd>
            </div>
            <div>
              <dt>Pago</dt>
              <dd>{formatCurrency(t.pago)}</dd>
            </div>
            <div>
              <dt>Em aberto</dt>
              <dd className={t.aberto ? "is-aberto" : ""}>{formatCurrency(t.aberto)}</dd>
            </div>
          </>
        )}
        {pode.clinico && (
          <div>
            <dt>Evoluções finalizadas</dt>
            <dd>{prontas}</dd>
          </div>
        )}
      </dl>
      {pode.clinico && rascunhos > 0 && (
        <p className="field-hint">
          {rascunhos === 1 ? "1 evolução ainda é rascunho e fica" : `${rascunhos} evoluções ainda são rascunho e ficam`} fora do PDF. Finalize na agenda do dia.
        </p>
      )}

      {sessoes === null ? (
        <p className="part-vazio">
          <Loader2 size={14} className="wa-spin" /> Carregando…
        </p>
      ) : !lista.length ? (
        <p className="part-vazio">Nenhuma sessão neste mês.</p>
      ) : (
        <div className="part-rolagem">
          <table className="data-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Profissional</th>
                <th>Situação</th>
                {pode.dinheiro && <th className="part-num">Valor</th>}
                {pode.dinheiro && <th className="part-num">Pagamento</th>}
              </tr>
            </thead>
            <tbody>
              {lista.map((s) => (
                <tr key={s.id}>
                  <td>
                    {formatDateBr(s.date)} às {s.time}
                  </td>
                  <td>{s.professionalName}</td>
                  <td>
                    <Situacao status={s.status} />
                  </td>
                  {pode.dinheiro && <td className="part-num">{formatCurrency(s.priceCents)}</td>}
                  {pode.dinheiro && (
                    <td className="part-num">
                      {(s.priceCents || 0) > 0 && (s.paidCents || 0) >= (s.priceCents || 0) ? (
                        <span className="badge badge-ok">Pago</span>
                      ) : compareceu(s) && (s.priceCents || 0) > 0 ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRecebendo(s)}>
                          <Wallet size={14} /> Receber
                        </button>
                      ) : s.paidCents ? (
                        formatCurrency(s.paidCents)
                      ) : (
                        "–"
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {recebendo && (
        <ReceberComo
          titulo={`${recebendo.patientName}, sessão de ${formatDateBr(recebendo.date)}`}
          valorCents={(recebendo.priceCents || 0) - (recebendo.paidCents || 0)}
          onFechar={() => setRecebendo(null)}
          onConfirmar={async (method) => {
            try {
              await api.fila.pagamento(recebendo.id, { method, amountCents: (recebendo.priceCents || 0) - (recebendo.paidCents || 0) });
              await carregar();
            } catch (e) {
              setErro(erroDe(e, "Não deu para registrar o recebimento."));
            }
            setRecebendo(null);
          }}
        />
      )}
    </section>
  );
};
