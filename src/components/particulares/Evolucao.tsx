import React, { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, PencilLine } from "lucide-react";
import { api, type EvolucaoParticular, type SessaoParticular } from "../../lib/api";
import { Aviso, erroDe, type Pendente } from "./comum";

/**
 * Evolução da sessão. É um registro do prontuário: enquanto se escreve fica salvo como rascunho,
 * e depois de finalizado não muda mais, só recebe correção.
 */
export const Evolucao: React.FC<{ sessao: SessaoParticular; pendente: Pendente; onMudou: () => Promise<void> | void }> = ({ sessao, pendente, onMudou }) => {
  const notas = sessao.evolucoes || [];
  const meu = notas.find((n) => n.draft && n.mine);
  const prontas = notas.filter((n) => !n.draft);
  const deOutros = notas.filter((n) => n.draft && !n.mine);
  const temOriginal = prontas.some((n) => !n.amendment);

  const [texto, setTexto] = useState(meu?.text || "");
  const [estado, setEstado] = useState<"" | "salvando" | "salvo">(meu ? "salvo" : "");
  const [erro, setErro] = useState("");
  const [finalizando, setFinalizando] = useState(false);
  const [escrever, setEscrever] = useState(!temOriginal || Boolean(meu));

  // Uma gravação por vez, na ordem: digitar rápido não cria dois rascunhos.
  const nota = useRef(meu?.id || "");
  const gravado = useRef(meu?.text || "");
  const atual = useRef(texto);
  const fila = useRef<Promise<void>>(Promise.resolve());
  const espera = useRef(0);
  atual.current = texto;

  const gravar = useCallback(
    (finalizar = false) => {
      window.clearTimeout(espera.current);
      const passo = fila.current.then(async () => {
        const t = atual.current.trim();
        if (!finalizar && t === gravado.current.trim()) return;
        if (!t) {
          if (nota.current) await api.admin.deleteClinicalNote(sessao.patientId, nota.current);
          nota.current = "";
          gravado.current = "";
          return;
        }
        const corpo = { content: t, status: finalizar ? "finalized" : "draft" };
        if (nota.current) await api.admin.updateClinicalNote(sessao.patientId, nota.current, corpo);
        else {
          const r = (await api.admin.addClinicalNote(sessao.patientId, { ...corpo, noteType: "evolution", title: "Sessão particular", appointmentId: sessao.id })) as { note?: { id?: string } };
          nota.current = r.note?.id || "";
        }
        gravado.current = t;
      });
      fila.current = passo.catch(() => undefined);
      return passo;
    },
    [sessao.id, sessao.patientId],
  );

  const rascunho = useCallback(async () => {
    setEstado("salvando");
    try {
      await gravar();
      setEstado(gravado.current ? "salvo" : "");
      setErro("");
    } catch (e) {
      setEstado("");
      setErro(`O rascunho não foi salvo: ${erroDe(e, "sem resposta do servidor")}`);
    }
  }, [gravar]);

  // Trocar de sessão, dia ou aba espera o rascunho; sair pelo menu grava o que faltava ao fechar.
  useEffect(() => {
    pendente.current = async () => {
      try {
        await gravar();
        return true;
      } catch (e) {
        setErro(`O rascunho não foi salvo: ${erroDe(e, "sem resposta do servidor")}`);
        return window.confirm("O texto da evolução não foi salvo. Sair e perder o que escreveu?");
      }
    };
    return () => {
      pendente.current = null;
      void gravar().catch(() => undefined);
    };
  }, [gravar, pendente]);
  useEffect(() => {
    const sair = (e: BeforeUnloadEvent) => {
      if (atual.current.trim() !== gravado.current.trim()) e.preventDefault();
    };
    window.addEventListener("beforeunload", sair);
    return () => window.removeEventListener("beforeunload", sair);
  }, []);

  const digitar = (v: string) => {
    setTexto(v);
    setEstado("");
    window.clearTimeout(espera.current);
    espera.current = window.setTimeout(() => void rascunho(), 1500);
  };

  const finalizar = async () => {
    if (!texto.trim() || !window.confirm("Finalizar esta evolução?\n\nDepois de finalizada ela não pode ser alterada, só receber uma correção.")) return;
    setFinalizando(true);
    try {
      await gravar(true);
      nota.current = "";
      gravado.current = "";
      atual.current = "";
      setTexto("");
      setEstado("");
      setErro("");
      setEscrever(false);
      await onMudou();
    } catch (e) {
      setErro(erroDe(e, "Não deu para finalizar."));
    } finally {
      setFinalizando(false);
    }
  };

  return (
    <section className="part-bloco">
      <h3>Evolução</h3>
      {prontas.map((n) => (
        <NotaPronta key={n.id} nota={n} patientId={sessao.patientId} onMudou={onMudou} />
      ))}
      {deOutros.map((n) => (
        <div key={n.id} className="part-nota">
          <span className="badge badge-warn">Rascunho de {n.author || "outra pessoa"}</span>
          <p>{n.text}</p>
        </div>
      ))}
      {escrever ? (
        <>
          <textarea
            className="textarea"
            rows={6}
            value={texto}
            maxLength={8000}
            aria-label="Texto da evolução"
            placeholder="O que foi feito e como o paciente respondeu."
            onChange={(e) => digitar(e.target.value)}
            onBlur={() => void rascunho()}
          />
          <div className="part-linha">
            <span className="field-hint part-cresce" aria-live="polite">
              {estado === "salvando" ? "Salvando…" : estado === "salvo" ? "Rascunho salvo. Só entra no PDF depois de finalizado." : "Salva sozinho enquanto você escreve."}
            </span>
            <button type="button" className="btn btn-primary btn-sm" disabled={!texto.trim() || finalizando} onClick={() => void finalizar()}>
              {finalizando ? <Loader2 size={14} className="wa-spin" /> : <CheckCircle2 size={14} />} Finalizar evolução
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="btn btn-ghost btn-sm part-inicio" onClick={() => setEscrever(true)}>
          Escrever outra evolução
        </button>
      )}
      {erro && <Aviso tipo="err">{erro}</Aviso>}
    </section>
  );
};

const NotaPronta: React.FC<{ nota: EvolucaoParticular; patientId: string; onMudou: () => Promise<void> | void }> = ({ nota, patientId, onMudou }) => {
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [texto, setTexto] = useState("");
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState("");

  const corrigir = async () => {
    setBusy(true);
    try {
      await api.admin.addNoteAmendment(patientId, nota.id, { reason: motivo.trim(), content: texto.trim() });
      setAberto(false);
      setMotivo("");
      setTexto("");
      setErro("");
      await onMudou();
    } catch (e) {
      setErro(erroDe(e, "Não deu para registrar a correção."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="part-nota">
      <div className="part-linha">
        <strong className="part-cresce">
          {nota.amendment ? `Correção${nota.reason ? `: ${nota.reason}` : ""}` : "Finalizada"}
          <small>{[nota.author, nota.registry].filter(Boolean).join(" · ")}</small>
        </strong>
        {!nota.amendment && !aberto && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAberto(true)}>
            <PencilLine size={14} /> Corrigir
          </button>
        )}
      </div>
      <p>{nota.text}</p>
      {aberto && (
        <div className="part-corrigir">
          <input className="input" value={motivo} maxLength={300} aria-label="Motivo da correção" placeholder="Motivo da correção" onChange={(e) => setMotivo(e.target.value)} />
          <textarea className="textarea" rows={3} value={texto} maxLength={4000} aria-label="Texto correto" placeholder="Texto correto" onChange={(e) => setTexto(e.target.value)} />
          <div className="part-linha part-fim">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAberto(false)}>
              Cancelar
            </button>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy || motivo.trim().length < 3 || texto.trim().length < 3} onClick={() => void corrigir()}>
              Registrar correção
            </button>
          </div>
        </div>
      )}
      {erro && <Aviso tipo="err">{erro}</Aviso>}
    </div>
  );
};
