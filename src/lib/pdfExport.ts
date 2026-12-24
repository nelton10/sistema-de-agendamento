import html2pdf from "html2pdf.js";

export interface LetterheadConfig {
  clinicName: string;
  professionalName: string;
  council: string;
  phone: string;
  address: string;
  logoDataUrl?: string;
  signatureDataUrl?: string;
}

const DEFAULT_LETTERHEAD: LetterheadConfig = {
  clinicName: "Sistema de Agendamento — Atendimento Particular",
  professionalName: "Dra. Isa",
  council: "CRP / CREFITO 00/00000",
  phone: "(47) 98824-2151",
  address: "Rua Exemplo, 120 — Centro",
  logoDataUrl: "",
  signatureDataUrl: "",
};

export function getSavedLetterhead(): LetterheadConfig {
  try {
    const raw = localStorage.getItem("pulso_particulares_v1");
    if (!raw) return DEFAULT_LETTERHEAD;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_LETTERHEAD, ...(parsed.letterhead || {}) };
  } catch {
    return DEFAULT_LETTERHEAD;
  }
}

export function exportHtmlAsPdf(filename: string, bodyHtml: string, customLetterhead?: LetterheadConfig) {
  const lh = customLetterhead || getSavedLetterhead();
  const container = document.createElement("div");
  container.style.padding = "28px";
  container.style.fontFamily = "Arial, sans-serif";
  container.style.color = "#0f172a";
  container.innerHTML = `
    <div style="border-top:4px solid #1f56ff;padding-top:12px;border-bottom:1px solid #cbd5e1;padding-bottom:12px;margin-bottom:18px;display:flex;align-items:center;gap:14px;">
      ${lh.logoDataUrl ? `<img src="${lh.logoDataUrl}" style="height:48px;width:48px;object-fit:contain;border-radius:6px;" />` : ""}
      <div>
        <div style="font-size:16px;font-weight:700;color:#032952;">${lh.clinicName}</div>
        <div style="font-size:11px;color:#475569;margin-top:4px;">${lh.professionalName} • ${lh.council}</div>
        <div style="font-size:10px;color:#64748b;margin-top:2px;">${lh.phone} | ${lh.address}</div>
      </div>
    </div>
    ${bodyHtml}
    <div style="margin-top:48px;text-align:center;">
      ${lh.signatureDataUrl ? `<img src="${lh.signatureDataUrl}" style="height:48px;margin:0 auto 4px;display:block;" />` : ""}
      <div style="width:200px;border-top:1px solid #334155;margin:0 auto;padding-top:6px;font-size:11px;font-weight:700;">${lh.professionalName}</div>
      <div style="font-size:10px;color:#64748b;">${lh.council}</div>
    </div>
  `;

  html2pdf()
    .set({
      margin: 10,
      filename: filename.endsWith(".pdf") ? filename : `${filename}.pdf`,
      image: { type: "jpeg", quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
    })
    .from(container)
    .save();
}
