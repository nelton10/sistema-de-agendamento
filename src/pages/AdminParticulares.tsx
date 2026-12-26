import React, { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, FileText, Loader2, PenLine, Users } from "lucide-react";
import { api, type AdminContextResponse, type FichaParticular, type Timbrado } from "../lib/api";
import { hojeBr } from "../lib/datas";
import type { Access } from "../lib/spaces";
import { AgendaDoDia } from "../components/particulares/AgendaDoDia";
import { ExtratoDoMes } from "../components/particulares/ExtratoDoMes";
import { ImportarNavegador } from "../components/particulares/ImportarNavegador";
import { PacientesParticulares } from "../components/particulares/PacientesParticulares";
import { PapelTimbrado } from "../components/particulares/PapelTimbrado";
import { Aviso, erroDe, type Permissoes } from "../components/particulares/comum";
import "../styles/atendimento.css";
import "../styles/contratos.css";
import "../styles/equipes.css";
import "../styles/whatsapp.css";
import "../styles/particulares.css";

type Aba = "agenda" | "pacientes" | "extrato" | "timbrado";

/**
 * Atendimentos particulares: sessões semanais, anamnese, evolução e extrato em PDF.
 * Usa o mesmo cadastro de pacientes, a mesma agenda e o mesmo prontuário do resto do sistema.
 */
export const AdminParticulares: React.FC<{ context: AdminContextResponse; accesses: Access[] }> = ({ context, accesses }) => {
  const [fichas, setFichas] = useState<FichaParticular[]>([]);
  const [timbre, setTimbre] = useState<Timbrado | null>(null);
  const [erro, setErro] = useState("");
  const [aba, setAba] = useState<Aba>("agenda");
  const [dia, setDia] = useState(hojeBr);
  const [paciente, setPaciente] = useState("");
  /** Muda depois da importação: as abas buscam as sessões de novo. */
  const [versao, setVersao] = useState(0);
  const sujo = useRef(false);
  const pendente = useRef<(() => Promise<boolean>) | null>(null);

  const gestao = accesses.includes("gestao");
  const pode: Permissoes = {
    gestao,
    dinheiro: gestao || accesses.includes("recepcao"),
    clinico: gestao || accesses.includes("profissional"),
  };

  const carregar = useCallback(async () => {
    try {
      const [p, t] = await Promise.all([api.particulares.pacientes(), api.particulares.timbrado()]);
      setFichas(p.patients);
      setTimbre(t);
      setErro("");
    } catch (e) {
      setErro(erroDe(e, "Não foi possível carregar os atendimentos particulares."));
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar, context.clinic?.id]);

  useEffect(() => {
    const sair = (e: BeforeUnloadEvent) => sujo.current && e.preventDefault();
    window.addEventListener("beforeunload", sair);
    return () => window.removeEventListener("beforeunload", sair);
  }, []);

  const onSujo = useCallback((v: boolean) => {
    sujo.current = v;
  }, []);
  const podeSair = useCallback(() => !sujo.current || window.confirm("A ficha tem mudanças que não foram salvas. Sair assim mesmo?"), []);

  const abas: { id: Aba; rotulo: string; icone: React.ReactNode }[] = [
    { id: "agenda", rotulo: "Agenda do dia", icone: <CalendarDays size={15} /> },
    { id: "pacientes", rotulo: pode.clinico ? "Pacientes e anamnese" : "Pacientes", icone: <Users size={15} /> },
    { id: "extrato", rotulo: pode.dinheiro ? (pode.clinico ? "Extrato e evoluções" : "Extrato") : "Evoluções", icone: <FileText size={15} /> },
    { id: "timbrado", rotulo: "Papel timbrado", icone: <PenLine size={15} /> },
  ];

  const comum = timbre && { fichas, profissionais: timbre.professionals, eu: timbre.me, pode };

  return (
    <div className="part-page">
      <div className="page-head">
        <div className="page-head-copy">
          <span className="page-eyebrow">Pacientes</span>
          <h1 className="page-title">Particulares</h1>
          <p className="page-sub">{pode.clinico ? "Sessões, anamnese, evolução e documentos em PDF de quem é atendido toda semana." : "Sessões, recebimentos e extrato de quem é atendido toda semana."}</p>
        </div>
      </div>

      {erro && (
        <div className="wa-notice wa-notice-err" role="alert">
          <span className="part-cresce">{erro}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void carregar()}>
            Tentar de novo
          </button>
        </div>
      )}

      {!comum || !timbre ? (
        !erro && (
          <p className="part-vazio">
            <Loader2 size={14} className="wa-spin" /> Carregando…
          </p>
        )
      ) : (
        <>
          {gestao && (
            <ImportarNavegador
              profissionais={timbre.professionals}
              onMudou={async () => {
                await carregar();
                setVersao((v) => v + 1);
              }}
            />
          )}
          {!timbre.professionals.length && <Aviso tipo="err">Cadastre quem atende em Configurações para poder marcar sessões.</Aviso>}
          <nav className="ct-tabs part-abas" aria-label="Partes de Particulares">
            {abas.map((a) => (
              <button
                key={a.id}
                type="button"
                className={aba === a.id ? "is-active" : ""}
                aria-current={aba === a.id ? "page" : undefined}
                onClick={async () => {
                  if (aba === a.id || !podeSair()) return;
                  if (pendente.current && !(await pendente.current())) return;
                  sujo.current = false;
                  setAba(a.id);
                }}
              >
                {a.icone} {a.rotulo}
              </button>
            ))}
          </nav>
          {aba === "agenda" && <AgendaDoDia key={versao} {...comum} dia={dia} onDia={setDia} pendente={pendente} />}
          {aba === "pacientes" && <PacientesParticulares {...comum} aberto={paciente} onAbrir={setPaciente} onMudou={carregar} onSujo={onSujo} podeSair={podeSair} />}
          {aba === "extrato" && <ExtratoDoMes key={versao} {...comum} aberto={paciente} onAbrir={setPaciente} />}
          {aba === "timbrado" && <PapelTimbrado timbre={timbre} pode={pode} onMudou={carregar} />}
        </>
      )}
    </div>
  );
};
