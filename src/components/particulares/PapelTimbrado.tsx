import React, { useState } from "react";
import { ImageUp, Loader2, Trash2 } from "lucide-react";
import { api, type Timbrado } from "../../lib/api";
import { imagemParaPdf } from "../../lib/pdfTimbrado";
import { navigate } from "../../lib/router";
import { Aviso, erroDe, type Permissoes, type Profissional } from "./comum";

/** De onde saem o cabeçalho e a assinatura dos PDFs: do cadastro da clínica e de cada profissional. */
export const PapelTimbrado: React.FC<{ timbre: Timbrado; pode: Permissoes; onMudou: () => Promise<void> }> = ({ timbre, pode, onMudou }) => {
  const c = timbre.clinic;
  return (
    <div className="part-duas is-igual">
      <section className="panel">
        <div>
          <h2 className="panel-title">Cabeçalho dos PDFs</h2>
          <p className="panel-sub">Usa o cadastro da clínica. Mudou lá, muda em todos os documentos.</p>
        </div>
        <div className="part-timbre">
          {c.logoUrl && <img src={c.logoUrl} alt="Logo da clínica" />}
          <div>
            <strong>{c.name}</strong>
            <span>{[c.phone, c.email].filter(Boolean).join(" · ") || "Sem telefone cadastrado"}</span>
            <span>{c.address || "Sem endereço cadastrado"}</span>
            {c.cnpj && <span>CNPJ {c.cnpj}</span>}
          </div>
        </div>
        {!c.logoUrl && <p className="field-hint">Sem logo: o cabeçalho sai só com o nome.</p>}
        {pode.gestao && (
          <button type="button" className="btn btn-secondary btn-sm part-inicio" onClick={() => navigate("/admin/site")}>
            Mudar dados e logo no Estúdio do Site
          </button>
        )}
      </section>
      <section className="panel">
        <div>
          <h2 className="panel-title">Assinaturas</h2>
          <p className="panel-sub">Cada documento sai com o nome, o registro e a assinatura de quem atende. A imagem só é usada pelo próprio profissional ou pela gestão; para os outros fica a linha, para assinar à mão.</p>
        </div>
        <ul className="part-assinaturas">
          {timbre.professionals.map((p) => (
            <Assinatura key={p.id} prof={p} onMudou={onMudou} />
          ))}
        </ul>
        {!timbre.professionals.length && <p className="part-vazio">Nenhum profissional cadastrado.</p>}
        {pode.gestao && (
          <button type="button" className="btn btn-secondary btn-sm part-inicio" onClick={() => navigate("/admin/configuracoes#acessos")}>
            Cadastrar profissional ou mudar o registro
          </button>
        )}
      </section>
    </div>
  );
};

const Assinatura: React.FC<{ prof: Profissional; onMudou: () => Promise<void> }> = ({ prof, onMudou }) => {
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState("");

  const fazer = async (acao: () => Promise<unknown>) => {
    setBusy(true);
    setErro("");
    try {
      await acao();
      await onMudou();
    } catch (e) {
      setErro(erroDe(e, "Não deu para salvar a assinatura."));
    } finally {
      setBusy(false);
    }
  };
  const enviar = (arquivo: File) =>
    fazer(async () => {
      const url = URL.createObjectURL(arquivo);
      try {
        // Foto do celular vem enorme: reduz antes de enviar.
        const img = await imagemParaPdf(url, 900);
        if (!img) throw new Error("Não deu para abrir a imagem. Envie em PNG ou JPG.");
        await api.particulares.enviarAssinatura(prof.id, img.dataUrl.split(",")[1]);
      } finally {
        URL.revokeObjectURL(url);
      }
    });

  return (
    <li>
      <div className="part-cresce">
        <strong>{prof.name}</strong>
        <small>{[prof.role, prof.registry || "sem registro no cadastro"].filter(Boolean).join(" · ")}</small>
        {erro && <Aviso tipo="err">{erro}</Aviso>}
      </div>
      {prof.signature && <img src={prof.signature} alt={`Assinatura de ${prof.name}`} />}
      {prof.canSign && (
        <>
          <label className="btn btn-secondary btn-sm">
            {busy ? <Loader2 size={14} className="wa-spin" /> : <ImageUp size={14} />} {prof.signature ? "Trocar" : "Enviar"}
            <input
              className="sr-only"
              type="file"
              accept="image/png,image/jpeg"
              disabled={busy}
              onChange={(e) => {
                const a = e.target.files?.[0];
                e.target.value = "";
                if (a) void enviar(a);
              }}
            />
          </label>
          {prof.signature && (
            <button
              type="button"
              className="pulso-icon-btn"
              aria-label={`Apagar a assinatura de ${prof.name}`}
              disabled={busy}
              onClick={() => window.confirm(`Apagar a assinatura de ${prof.name}?`) && void fazer(() => api.particulares.apagarAssinatura(prof.id))}
            >
              <Trash2 size={15} />
            </button>
          )}
        </>
      )}
    </li>
  );
};
