import React, { useMemo, useState } from "react";
import { DatabaseBackup, Loader2 } from "lucide-react";
import { api, formatDateBr } from "../../lib/api";
import { Aviso, Campo, erroDe, type Profissional } from "./comum";

/*
 * A primeira versão de Particulares guardava tudo no navegador (localStorage). Aqui a gestão leva
 * esses dados para o banco e depois apaga a cópia, que ficava legível para quem usasse o computador.
 */
const CHAVE = "pulso_particulares_v1";
const MAX_ANEXO = 8 * 1024 * 1024;
/** Pacientes de exemplo que vinham na tela antiga: aparecem na lista, mas desmarcados. */
const EXEMPLOS: Record<string, string> = { pat1: "Rafael Mendes", pat2: "Danton Silva", pat3: "Lucas Oliveira", pat4: "Newton Costa" };

interface Antigo {
  professionals?: { id: string; name: string }[];
  patients?: {
    id: string;
    name: string;
    cpf?: string;
    birthDate?: string;
    responsible?: string;
    phone?: string;
    sessionPrice?: number;
    weeklyDays?: number[];
    defaultTime?: string;
    defaultProfessionalId?: string;
    materialsPlan?: string;
    anamnese?: { complaint?: string; history?: string; medications?: string; observations?: string };
    attachments?: { name: string; dataUrl: string }[];
  }[];
  appointments?: { id: string; patientId: string; professionalId: string; date: string; time: string; price?: number; materials?: string; status?: string; evolution?: string }[];
}

function lerAntigo(): Antigo | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || "null") as Antigo | null;
    return v && Array.isArray(v.patients) ? v : null;
  } catch {
    return null;
  }
}
const quantos = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const semTitulo = (n: string) => n.toLowerCase().replace(/^(dra?|prof[a]?)\.?\s+/, "").trim();
const mimeDe = (nome: string) =>
  ({ pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })[nome.split(".").pop()?.toLowerCase() || ""] || "";

export const ImportarNavegador: React.FC<{ profissionais: Profissional[]; onMudou: () => Promise<void> }> = ({ profissionais, onMudou }) => {
  const [antigo, setAntigo] = useState(lerAntigo);
  const [aberto, setAberto] = useState(false);
  const [quais, setQuais] = useState<Set<string>>(() => new Set((antigo?.patients || []).filter((p) => EXEMPLOS[p.id] !== p.name).map((p) => p.id)));
  const [quem, setQuem] = useState<Record<string, string>>(() =>
    Object.fromEntries((antigo?.professionals || []).map((a) => [a.id, profissionais.find((p) => semTitulo(p.name) === semTitulo(a.name))?.id || (profissionais.length === 1 ? profissionais[0].id : "")])),
  );
  const [busy, setBusy] = useState("");
  const [erro, setErro] = useState("");
  const [feito, setFeito] = useState<{ texto: string; avisos: string[] } | null>(null);

  const pacientes = antigo?.patients || [];
  const sessoes = useMemo(() => (antigo?.appointments || []).filter((a) => quais.has(a.patientId)), [antigo, quais]);
  if (!antigo || !pacientes.length) return null;

  const usados = (antigo.professionals || []).filter((x) => sessoes.some((s) => s.professionalId === x.id) || pacientes.some((p) => quais.has(p.id) && p.defaultProfessionalId === x.id));
  const orfas = sessoes.filter((s) => !antigo.professionals?.some((x) => x.id === s.professionalId)).length;
  const falta = usados.some((x) => !quem[x.id]);

  const importar = async () => {
    setErro("");
    setBusy("Importando…");
    try {
      const escolhidos = pacientes.filter((p) => quais.has(p.id));
      const r = await api.particulares.importar({
        patients: escolhidos.map((p) => ({
          oldId: p.id,
          name: p.name,
          cpf: p.cpf,
          phone: p.phone,
          birthDate: p.birthDate,
          responsible: p.responsible,
          sessionPriceCents: Math.round((Number(p.sessionPrice) || 0) * 100),
          weeklyDays: p.weeklyDays || [],
          defaultTime: p.defaultTime,
          professionalId: quem[p.defaultProfessionalId || ""] || "",
          materialsPlan: p.materialsPlan,
          anamnese: { queixa: p.anamnese?.complaint, historico: p.anamnese?.history, medicacoes: p.anamnese?.medications, observacoes: p.anamnese?.observations },
        })),
        appointments: sessoes
          .filter((s) => quem[s.professionalId])
          .map((s) => ({
            oldId: s.id,
            patientOldId: s.patientId,
            professionalId: quem[s.professionalId],
            date: s.date,
            time: s.time,
            priceCents: Math.round((Number(s.price) || 0) * 100),
            materials: s.materials,
            status: s.status,
            evolution: s.evolution,
          })),
      });
      const avisos = [...r.warnings];
      let arquivos = 0;
      for (const p of escolhidos) {
        const destino = r.patients.find((x) => x.oldId === p.id)?.patientId;
        const anexos = p.attachments || [];
        if (!destino || !anexos.length) continue;
        setBusy(`Enviando os arquivos de ${p.name}…`);
        const jaTem = new Set((await api.fila.anexos(destino)).anexos.map((a) => `${a.fileName}|${a.sizeBytes}`));
        for (const a of anexos) {
          const dataBase64 = a.dataUrl.split(",")[1] || "";
          const bytes = Math.floor((dataBase64.replace(/=+$/, "").length * 3) / 4);
          if (jaTem.has(`${a.name}|${bytes}`)) continue;
          try {
            if (!mimeDe(a.name)) throw new Error("não é PDF nem Word");
            if (bytes > MAX_ANEXO) throw new Error("maior que 8 MB");
            await api.fila.anexar({ patientId: destino, file: { name: a.name, mime: mimeDe(a.name), dataBase64 } });
            arquivos += 1;
          } catch (e) {
            avisos.push(`${p.name}: o arquivo ${a.name} não entrou (${erroDe(e, "falha no envio")}).`);
          }
        }
      }
      if (orfas) avisos.push(`Ficou de fora: ${quantos(orfas, "sessão", "sessões")} de um profissional apagado na tela antiga.`);
      setFeito({ texto: `Entraram no sistema: ${quantos(r.patients.length, "paciente", "pacientes")}, ${quantos(r.sessions, "sessão", "sessões")} e ${quantos(arquivos, "arquivo", "arquivos")}.`, avisos });
      await onMudou();
    } catch (e) {
      setErro(erroDe(e, "Não deu para importar. Nada foi apagado do navegador."));
    } finally {
      setBusy("");
    }
  };

  const apagar = () => {
    if (!window.confirm("Apagar a cópia antiga deste navegador?\n\nConfira antes se os pacientes, sessões e arquivos aparecem no sistema. O que não foi importado será perdido.")) return;
    localStorage.removeItem(CHAVE);
    setAntigo(null);
  };

  return (
    <section className="panel part-importar">
      <div className="panel-head">
        <div className="part-cresce">
          <h2 className="panel-title">Há dados antigos guardados só neste navegador</h2>
          <p className="panel-sub">
            {quantos(pacientes.length, "paciente", "pacientes")} e {quantos(antigo.appointments?.length || 0, "sessão", "sessões")} da versão anterior desta tela. Leve para o sistema para ter cópia de segurança e acesso com senha.
          </p>
        </div>
        {!aberto && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAberto(true)}>
            <DatabaseBackup size={14} /> Ver e importar
          </button>
        )}
      </div>

      {aberto && !feito && (
        <>
          <fieldset className="part-escolha">
            <legend>Pacientes</legend>
            {pacientes.map((p) => {
              const n = (antigo.appointments || []).filter((a) => a.patientId === p.id);
              const ultima = n.map((a) => a.date).sort().pop();
              return (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    checked={quais.has(p.id)}
                    onChange={(e) => {
                      const s = new Set(quais);
                      if (e.target.checked) s.add(p.id);
                      else s.delete(p.id);
                      setQuais(s);
                    }}
                  />
                  <span>
                    {p.name}
                    <small>
                      {quantos(n.length, "sessão", "sessões")}{ultima && `, a última em ${formatDateBr(ultima)}`}
                      {p.attachments?.length ? `, ${quantos(p.attachments.length, "arquivo", "arquivos")}` : ""}
                      {EXEMPLOS[p.id] === p.name && " · nome que vinha de exemplo: marque se for paciente de verdade"}
                    </small>
                  </span>
                </label>
              );
            })}
          </fieldset>
          {usados.length > 0 && (
            <div className="part-campos">
              {usados.map((x) => (
                <Campo key={x.id} rotulo={`${x.name} é`}>
                  <select className="select" value={quem[x.id] || ""} onChange={(e) => setQuem({ ...quem, [x.id]: e.target.value })}>
                    <option value="">Escolha o profissional…</option>
                    {profissionais.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Campo>
              ))}
            </div>
          )}
          <div className="part-linha part-fim">
            <span className="field-hint part-cresce">{busy || "Pode repetir: o que já entrou não duplica."}</span>
            <button type="button" className="btn btn-primary" disabled={Boolean(busy) || !quais.size || falta} onClick={() => void importar()}>
              {busy ? <Loader2 size={16} className="wa-spin" /> : <DatabaseBackup size={16} />} Importar {quais.size} {quais.size === 1 ? "paciente" : "pacientes"}
            </button>
          </div>
        </>
      )}

      {erro && <Aviso tipo="err">{erro}</Aviso>}
      {feito && (
        <>
          <Aviso tipo="ok">{feito.texto} Logo e assinatura precisam ser enviadas de novo em Papel timbrado.</Aviso>
          {feito.avisos.length > 0 && (
            <ul className="part-avisos">
              {feito.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {(feito || (aberto && !quais.size)) && (
        <div className="part-linha part-fim">
          <button type="button" className="btn btn-danger btn-sm" onClick={apagar}>
            Apagar a cópia deste navegador
          </button>
        </div>
      )}
    </section>
  );
};
