import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ClinicStat, type ClinicTone } from "../components/ClinicStat";
import type { ClinicIconName } from "../lib/clinic-icons";
import { ChevronLeft, ChevronRight, FileDown, FileText, Loader2 } from "lucide-react";
import { api, ApiError, formatCurrency, type AdminContextResponse, type MonthReport } from "../lib/api";
import { compare, openMonthReport } from "../lib/relatorio-executivo";
import { exportHtmlAsPdf } from "../lib/pdfExport";
import { navigate } from "../lib/router";
import "../styles/relatorios.css";

const thisMonth = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 7);
function shift(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const pct = (v: number) => `${String(v).replace(".", ",")}%`;
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function csvCell(v: string | number) {
  const t = String(v);
  return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/** Exporta o relatório do mês em PDF com papel timbrado e assinatura. */
function downloadPdfReport(r: MonthReport) {
  const reais = (c: number) => `R$ ${(c / 100).toFixed(2).replace(".", ",")}`;
  const s = r.summary;
  const profRows = r.byProfessional
    .map(
      (p) =>
        `<tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px;">${p.name}</td><td style="padding:6px;">${p.completed}</td><td style="padding:6px;">${p.noShow}</td><td style="padding:6px;text-align:right;">${reais(p.producedCents)}</td><td style="padding:6px;text-align:right;">${reais(p.payoutCents)}</td></tr>`
    )
    .join("");
  exportHtmlAsPdf(
    `relatorio-${r.month}.pdf`,
    `
      <h2 style="color:#1f56ff;font-size:15px;">RELATÓRIO MENSAL — ${r.label.toUpperCase()}</h2>
      <p><strong>Horários marcados:</strong> ${s.scheduled} &nbsp;|&nbsp; <strong>Feitos:</strong> ${s.completed} &nbsp;|&nbsp; <strong>Faltas:</strong> ${s.noShow}</p>
      <p><strong>Produção:</strong> ${reais(s.producedCents)} &nbsp;|&nbsp; <strong>Recebido:</strong> ${reais(s.receivedCents)} &nbsp;|&nbsp; <strong>Resultado:</strong> ${reais(s.resultCents)}</p>
      <h3 style="font-size:13px;color:#032952;margin-top:14px;">Por Profissional</h3>
      <table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:6px;">
        <thead><tr style="background:#032952;color:#fff;"><th style="padding:6px;text-align:left;">Profissional</th><th style="padding:6px;text-align:left;">Feitos</th><th style="padding:6px;text-align:left;">Faltas</th><th style="padding:6px;text-align:right;">Produção</th><th style="padding:6px;text-align:right;">Repasse</th></tr></thead>
        <tbody>${profRows}</tbody>
      </table>
    `
  );
}

const KPI_ICON: Record<string, [ClinicIconName, ClinicTone]> = {
  "Atendimentos feitos": ["stethoscope", "azul"],
  Faltas: ["calendarX", "ambar"],
  Cancelados: ["xCircle", "grafite"],
  "Pacientes novos": ["userPlus", "lilas"],
  Recebido: ["wallet", "menta"],
  "Despesas pagas": ["receipt", "rosa"],
  "Repasse da equipe": ["handHeart", "agua"],
  Resultado: ["chartUp", "azul"],
};

const Kpi: React.FC<{ label: string; value: string; sub?: string; cur: number; prev: number; lower?: boolean; prevLabel: string; tone?: "ok" | "err" }> = ({
  label,
  value,
  sub,
  cur,
  prev,
  lower,
  prevLabel,
  tone,
}) => {
  const c = compare(cur, prev, lower);
  const [icon, cor] = KPI_ICON[label] || (["chartUp", "azul"] as [ClinicIconName, ClinicTone]);
  return (
    <ClinicStat
      icon={tone === "err" ? "chartDown" : icon}
      tone={tone === "err" ? "ambar" : cor}
      hero={label === "Resultado" && tone === "ok"}
      label={label}
      value={value}
      sub={sub}
      badge={<span title={`Comparado a ${prevLabel}`}>{c.label}</span>}
      className={`rel-stat is-${c.trend}`}
    />
  );
};

/** Relatório do mês para o dono: atendimentos, faltas, dinheiro, equipe e quem pagou. */
export const AdminRelatorios: React.FC<{ context: AdminContextResponse }> = ({ context }) => {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<MonthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const load = useCallback(async (m: string) => {
    setLoading(true);
    setErr("");
    try {
      setData(await api.gestao.monthReport(m));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Não foi possível carregar o relatório.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(month);
  }, [load, month, context.clinic?.id]);

  const maxDay = useMemo(() => Math.max(1, ...(data?.daily || []).map((d) => d.completed + d.noShow)), [data]);
  const daysInMonth = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }, [month]);
  const dayMap = useMemo(() => new Map((data?.daily || []).map((d) => [Number(d.date.slice(8, 10)), d])), [data]);

  const s = data?.summary;
  const p = data?.previous.summary;
  const prevLabel = data?.previous.label || "";
  const clinicName = context.clinic?.name || "Clínica";
  const [popupBlocked, setPopupBlocked] = useState(false);

  return (
    <div className="rel-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Relatórios</h1>
          <p className="page-sub">O mês da clínica: atendimentos, faltas, dinheiro, equipe e quem pagou, comparado com o mês anterior.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" disabled={!data} onClick={() => data && downloadPdfReport(data)}>
            <FileDown size={15} /> Baixar PDF (Timbrado)
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!data}
            onClick={() => data && setPopupBlocked(!openMonthReport(data, clinicName))}
          >
            <FileText size={15} /> Relatório em PDF
          </button>
        </div>
      </div>

      <div className="rel-month">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMonth((m) => shift(m, -1))} aria-label="Mês anterior">
          <ChevronLeft size={16} />
        </button>
        <input
          type="month"
          className="input rel-month-input"
          value={month}
          max={thisMonth()}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          aria-label="Mês do relatório"
        />
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setMonth((m) => shift(m, 1))}
          disabled={month >= thisMonth()}
          aria-label="Próximo mês"
        >
          <ChevronRight size={16} />
        </button>
        <strong>{data ? cap(data.label) : ""}</strong>
        {data && <span className="rel-vs">comparado a {data.previous.label}</span>}
        {loading && <Loader2 size={15} className="wa-spin" aria-label="Carregando" />}
      </div>

      {popupBlocked && (
        <p className="rel-alert" role="alert">
          O navegador bloqueou a janela do relatório. Libere as janelas deste endereço e clique de novo.
        </p>
      )}
      {err && (
        <p className="rel-alert" role="alert">
          {err}
        </p>
      )}

      {s && p && data && (
        <>
          <section className="rel-section">
            <h2 className="rel-h2">Atendimentos</h2>
            <div className="rel-kpis">
              <Kpi label="Atendimentos feitos" value={String(s.completed)} sub={`${s.scheduled} horários marcados`} cur={s.completed} prev={p.completed} prevLabel={prevLabel} />
              <Kpi label="Faltas" value={String(s.noShow)} sub={`Taxa de falta ${pct(s.noShowRate)}`} cur={s.noShow} prev={p.noShow} lower prevLabel={prevLabel} />
              <Kpi label="Cancelados" value={String(s.cancelled)} cur={s.cancelled} prev={p.cancelled} lower prevLabel={prevLabel} />
              <Kpi label="Pacientes novos" value={String(s.newPatients)} sub={`${s.patientsSeen} pacientes atendidos`} cur={s.newPatients} prev={p.newPatients} prevLabel={prevLabel} />
            </div>

            <div className="panel rel-days">
              <div className="rel-days-head">
                <span>Atendimentos por dia</span>
                <span className="rel-legend">
                  <i className="is-done" /> feitos <i className="is-miss" /> faltas
                </span>
              </div>
              <div className="rel-bars" role="img" aria-label={`Atendimentos por dia em ${data.label}`}>
                {Array.from({ length: daysInMonth }, (_, i) => {
                  const d = dayMap.get(i + 1);
                  const done = d?.completed || 0;
                  const miss = d?.noShow || 0;
                  return (
                    <div key={i} className="rel-bar" title={`Dia ${i + 1}: ${done} feito(s), ${miss} falta(s)`}>
                      <div className="rel-bar-stack">
                        {miss > 0 && <span className="is-miss" style={{ height: `${(miss / maxDay) * 100}%` }} />}
                        {done > 0 && <span className="is-done" style={{ height: `${(done / maxDay) * 100}%` }} />}
                      </div>
                      <small>{(i + 1) % 5 === 1 || i + 1 === daysInMonth ? i + 1 : ""}</small>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="rel-section">
            <h2 className="rel-h2">Dinheiro</h2>
            <div className="rel-kpis">
              <Kpi label="Recebido" value={formatCurrency(s.receivedCents)} sub="Pelo dia em que entrou" cur={s.receivedCents} prev={p.receivedCents} prevLabel={prevLabel} />
              <Kpi label="Despesas pagas" value={formatCurrency(s.expensesCents)} cur={s.expensesCents} prev={p.expensesCents} lower prevLabel={prevLabel} />
              <Kpi label="Repasse da equipe" value={formatCurrency(s.payoutCents)} sub="Comissão sobre o recebido" cur={s.payoutCents} prev={p.payoutCents} lower prevLabel={prevLabel} />
              <Kpi
                label="Resultado"
                value={formatCurrency(s.resultCents)}
                sub="Recebido − despesas − repasse"
                cur={s.resultCents}
                prev={p.resultCents}
                prevLabel={prevLabel}
                tone={s.resultCents >= 0 ? "ok" : "err"}
              />
            </div>
            <div className="rel-notes">
              <span>
                Produção: <strong className="mono">{formatCurrency(s.producedCents)}</strong> (valor dos atendimentos feitos)
              </span>
              <span>
                Ticket médio: <strong className="mono">{formatCurrency(s.avgTicketCents)}</strong>
              </span>
              <span>
                A receber no mês: <strong className="mono">{formatCurrency(s.receivablePendingCents)}</strong>
              </span>
              {s.overdueCents > 0 && (
                <span className="is-err">
                  Em atraso: <strong className="mono">{formatCurrency(s.overdueCents)}</strong>
                </span>
              )}
            </div>
          </section>

          <section className="rel-section">
            <h2 className="rel-h2">Por profissional</h2>
            <div className="data-table-wrap">
              <table className="data-table rel-table">
                <thead>
                  <tr>
                    <th>Profissional</th>
                    <th>Marcados</th>
                    <th>Feitos</th>
                    <th>Faltas</th>
                    <th>Taxa de falta</th>
                    <th>Produção</th>
                    <th>Recebido</th>
                    <th>Repasse</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byProfessional.map((x) => (
                    <tr key={x.professionalId}>
                      <td>
                        <strong>{x.name}</strong>
                        <small>{x.role}</small>
                      </td>
                      <td className="mono">{x.scheduled}</td>
                      <td className="mono">{x.completed}</td>
                      <td className="mono">{x.noShow}</td>
                      <td className="mono">{pct(x.noShowRate)}</td>
                      <td className="mono">{formatCurrency(x.producedCents)}</td>
                      <td className="mono">{formatCurrency(x.receivedCents)}</td>
                      <td className="mono">
                        {formatCurrency(x.payoutCents)} <small>{pct(x.commissionPct)}</small>
                      </td>
                    </tr>
                  ))}
                  {!data.byProfessional.length && (
                    <tr>
                      <td colSpan={8} className="rel-empty">
                        Nenhum profissional com movimento no mês.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="rel-two">
            <section className="rel-section">
              <h2 className="rel-h2">Por serviço</h2>
              <div className="data-table-wrap">
                <table className="data-table rel-table">
                  <thead>
                    <tr>
                      <th>Serviço</th>
                      <th>Feitos</th>
                      <th>Produção</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byService.map((x) => (
                      <tr key={x.serviceId || "_"}>
                        <td>{x.name}</td>
                        <td className="mono">{x.completed}</td>
                        <td className="mono">{formatCurrency(x.producedCents)}</td>
                      </tr>
                    ))}
                    {!data.byService.length && (
                      <tr>
                        <td colSpan={3} className="rel-empty">
                          Nenhum atendimento feito no mês.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="rel-section">
              <h2 className="rel-h2">Quem pagou</h2>
              <div className="data-table-wrap">
                <table className="data-table rel-table">
                  <thead>
                    <tr>
                      <th>Pagador</th>
                      <th>Feitos</th>
                      <th>Produção</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byPayer.map((x) => (
                      <tr key={x.contractId || "_"}>
                        <td>{x.name}</td>
                        <td className="mono">{x.completed}</td>
                        <td className="mono">{formatCurrency(x.producedCents)}</td>
                      </tr>
                    ))}
                    {!data.byPayer.length && (
                      <tr>
                        <td colSpan={3} className="rel-empty">
                          Nenhum atendimento feito no mês.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      )}

      <section className="panel" style={{ padding: 20, marginTop: 20, display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <h2 className="rel-h2" style={{ margin: 0 }}>Extrato Mensal por Paciente & Evoluções em PDF (Papel Timbrado)</h2>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "#64748b" }}>
            Gere o extrato mensal individual (sessões realizadas e total cobrado) e o compilado mensal de evoluções para o conselho regional.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => navigate("/admin/particulares")}
        >
          <FileText size={14} /> Abrir Particulares & PDFs
        </button>
      </section>
    </div>
  );
};

export default AdminRelatorios;
