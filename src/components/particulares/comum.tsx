import React from "react";
import { ApiError, type FichaParticular, type SessaoParticular, type Timbrado } from "../../lib/api";
import { STATUS_SESSAO } from "../../lib/documentos-pdf";

/** O que a pessoa logada pode ver e fazer nesta tela (o servidor confere de novo). */
export interface Permissoes {
  /** Recepção e gestão: valor, recebimento, extrato. */
  dinheiro: boolean;
  /** Quem atende e gestão: anamnese, materiais, evolução, anexos. */
  clinico: boolean;
  gestao: boolean;
}

export type Profissional = Timbrado["professionals"][number];

/**
 * Quem está com texto por salvar deixa aqui como salvar. A tela espera isso terminar antes de
 * trocar de sessão, de dia ou de aba. Devolve false se a pessoa preferiu ficar.
 */
export type Pendente = React.RefObject<(() => Promise<boolean>) | null>;

export interface PainelProps {
  fichas: FichaParticular[];
  profissionais: Profissional[];
  eu: Timbrado["me"];
  pode: Permissoes;
}

export const erroDe = (e: unknown, padrao: string) => (e instanceof ApiError || e instanceof Error ? e.message : padrao);

const COR: Record<SessaoParticular["status"], string> = {
  scheduled: "badge-neutral",
  confirmed: "badge-info",
  waiting: "badge-info",
  called: "badge-info",
  in_progress: "badge-info",
  completed: "badge-ok",
  no_show: "badge-err",
  cancelled: "badge-neutral",
};
export const Situacao: React.FC<{ status: SessaoParticular["status"] }> = ({ status }) => <span className={`badge ${COR[status]}`}>{STATUS_SESSAO[status]}</span>;

export const Campo: React.FC<{ rotulo: string; dica?: string; largo?: boolean; children: React.ReactNode }> = ({ rotulo, dica, largo, children }) => (
  <label className={`field${largo ? " part-largo" : ""}`}>
    <span className="field-label">{rotulo}</span>
    {children}
    {dica && <span className="field-hint">{dica}</span>}
  </label>
);

export const Aviso: React.FC<{ tipo: "ok" | "err"; children: React.ReactNode }> = ({ tipo, children }) => (
  <div className={`wa-notice wa-notice-${tipo}`} role={tipo === "err" ? "alert" : "status"}>
    <span>{children}</span>
  </div>
);

/** Quem marca só na própria agenda (profissional sem recepção) não escolhe outro nome. */
export const profissionaisQueMarca = ({ profissionais, pode, eu }: Pick<PainelProps, "profissionais" | "pode" | "eu">) =>
  pode.dinheiro ? profissionais : profissionais.filter((p) => p.id === eu.professionalId);
