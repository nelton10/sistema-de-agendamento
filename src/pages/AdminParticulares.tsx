import React, { useEffect, useState } from "react";
import html2pdf from "html2pdf.js";
import {
  Calendar,
  CheckCircle2,
  FileDown,
  FileText,
  Paperclip,
  Plus,
  Save,
  Settings,
  Stethoscope,
  Trash2,
  Upload,
  Users,
  XCircle,
} from "lucide-react";

const STORAGE_KEY = "pulso_particulares_v1";

function todayStr(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function currentMonthStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

interface Attachment {
  id: string;
  name: string;
  size: number;
  uploadedAt: string;
  dataUrl: string;
}

interface Patient {
  id: string;
  name: string;
  cpf: string;
  birthDate: string;
  responsible: string;
  phone: string;
  sessionPrice: number;
  weeklyDays: number[];
  defaultTime: string;
  defaultProfessionalId: string;
  materialsPlan: string;
  anamnese: {
    complaint: string;
    history: string;
    medications: string;
    observations: string;
  };
  attachments: Attachment[];
}

interface Professional {
  id: string;
  name: string;
  cpf: string;
  phone: string;
  specialty: string;
  council: string;
}

interface Appointment {
  id: string;
  patientId: string;
  professionalId: string;
  date: string;
  time: string;
  price: number;
  materials: string;
  status: "agendado" | "compareceu" | "realizado" | "faltou";
  evolution: string;
}

interface Letterhead {
  clinicName: string;
  professionalName: string;
  council: string;
  phone: string;
  address: string;
  logoDataUrl?: string;
  signatureDataUrl: string;
}

interface StoreState {
  letterhead: Letterhead;
  professionals: Professional[];
  patients: Patient[];
  appointments: Appointment[];
}

const DEFAULT_STATE: StoreState = {
  letterhead: {
    clinicName: "Sistema de Agendamento — Atendimento Particular",
    professionalName: "Dra. Isa",
    council: "CRP / CREFITO 00/00000",
    phone: "(47) 98824-2151",
    address: "Rua Exemplo, 120 — Centro",
    signatureDataUrl: "",
  },
  professionals: [
    {
      id: "p1",
      name: "Dra. Isa",
      cpf: "111.222.333-44",
      phone: "(47) 99900-1122",
      specialty: "Psicologia / Terapia",
      council: "CRP 12/04521",
    },
    {
      id: "p2",
      name: "Dr. Danton",
      cpf: "555.666.777-88",
      phone: "(47) 99900-3344",
      specialty: "Fisioterapia",
      council: "CREFITO 10/18290",
    },
  ],
  patients: [
    {
      id: "pat1",
      name: "Rafael Mendes",
      cpf: "123.456.789-00",
      birthDate: "2018-05-14",
      responsible: "Mariana Mendes (Mãe)",
      phone: "(47) 99911-2233",
      sessionPrice: 180,
      weeklyDays: [1, 3],
      defaultTime: "07:00",
      defaultProfessionalId: "p1",
      materialsPlan: "Jogos de atenção compartilhada, prancha PECS e estímulos táteis.",
      anamnese: {
        complaint: "Dificuldade de comunicação funcional e interação social.",
        history: "Acompanhamento iniciado aos 6 anos com boa resposta a reforçadores visuais.",
        medications: "Nenhuma.",
        observations: "Gosta de atividades com música e blocos lógicos.",
      },
      attachments: [],
    },
    {
      id: "pat2",
      name: "Danton Silva",
      cpf: "234.567.890-11",
      birthDate: "2017-09-22",
      responsible: "Carlos Silva (Pai)",
      phone: "(47) 99888-4455",
      sessionPrice: 200,
      weeklyDays: [2, 4],
      defaultTime: "08:00",
      defaultProfessionalId: "p1",
      materialsPlan: "Circuito psicomotor e pareamento de figuras.",
      anamnese: {
        complaint: "Desenvolvimento motor fino e coordenação visomotora.",
        history: "Encaminhado pela pediatra para acompanhamento semanal.",
        medications: "Não faz uso.",
        observations: "Melhor rendimento no período da manhã.",
      },
      attachments: [],
    },
    {
      id: "pat3",
      name: "Lucas Oliveira",
      cpf: "345.678.901-22",
      birthDate: "2019-02-10",
      responsible: "Fernanda Oliveira (Mãe)",
      phone: "(47) 99777-6655",
      sessionPrice: 190,
      weeklyDays: [1, 5],
      defaultTime: "09:00",
      defaultProfessionalId: "p2",
      materialsPlan: "Exercícios de equilíbrio e propriocepção.",
      anamnese: {
        complaint: "Atraso motor leve e hipotonia.",
        history: "Em reabilitação fisioterapêutica há 4 meses.",
        medications: "Nenhuma.",
        observations: "Muito participativo quando acompanhado pelos pais.",
      },
      attachments: [],
    },
    {
      id: "pat4",
      name: "Newton Costa",
      cpf: "456.789.012-33",
      birthDate: "2016-08-19",
      responsible: "Patrícia Costa (Mãe)",
      phone: "(47) 99666-7788",
      sessionPrice: 210,
      weeklyDays: [2, 4],
      defaultTime: "10:00",
      defaultProfessionalId: "p2",
      materialsPlan: "Treino cognitivo, leitura guiada e atividades de atenção.",
      anamnese: {
        complaint: "Dificuldade de concentração e organização nas tarefas escolares.",
        history: "Avaliação multidisciplinar recente com indicação de acompanhamento semanal.",
        medications: "Nenhuma medicação contínua.",
        observations: "Ótima resposta a reforço positivo e jogos de tabuleiro.",
      },
      attachments: [],
    },
  ],
  appointments: [
    {
      id: "a1",
      patientId: "pat1",
      professionalId: "p1",
      date: todayStr(0),
      time: "07:00",
      price: 180,
      materials: "Jogos de atenção compartilhada e prancha PECS.",
      status: "realizado",
      evolution: "Paciente colaborativo, realizou 4/5 tentativas com apoio visual mínimo.",
    },
    {
      id: "a2",
      patientId: "pat2",
      professionalId: "p1",
      date: todayStr(0),
      time: "08:00",
      price: 200,
      materials: "Circuito psicomotor.",
      status: "compareceu",
      evolution: "Avanço na coordenação fina durante atividade de encaixe.",
    },
    {
      id: "a3",
      patientId: "pat3",
      professionalId: "p2",
      date: todayStr(0),
      time: "09:00",
      price: 190,
      materials: "Treino de equilíbrio e propriocepção.",
      status: "agendado",
      evolution: "",
    },
    {
      id: "a5",
      patientId: "pat4",
      professionalId: "p2",
      date: todayStr(0),
      time: "10:00",
      price: 210,
      materials: "Treino cognitivo e leitura guiada.",
      status: "agendado",
      evolution: "",
    },
    {
      id: "a4",
      patientId: "pat1",
      professionalId: "p1",
      date: todayStr(-2),
      time: "07:00",
      price: 180,
      materials: "Estímulos táteis.",
      status: "compareceu",
      evolution: "Boa adesão e nomeação espontânea de objetos.",
    },
    {
      id: "a6",
      patientId: "pat4",
      professionalId: "p2",
      date: todayStr(-3),
      time: "10:00",
      price: 210,
      materials: "Jogos de atenção e memória.",
      status: "realizado",
      evolution: "Newton manteve foco por 25 minutos consecutivos e concluiu todas as etapas propostas.",
    },
  ],
};

function loadState(): StoreState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    const existingPatients = Array.isArray(parsed.patients) ? parsed.patients : DEFAULT_STATE.patients;
    const hasNewton = existingPatients.some((p) => p.id === "pat4" || p.name === "Newton Costa");
    const patients = hasNewton ? existingPatients : [...existingPatients, DEFAULT_STATE.patients[3]];
    const existingApts = Array.isArray(parsed.appointments) ? parsed.appointments : DEFAULT_STATE.appointments;
    const missingApts = DEFAULT_STATE.appointments.filter(
      (da) => !existingApts.some((ea) => ea.id === da.id)
    );
    return {
      ...DEFAULT_STATE,
      ...parsed,
      patients,
      appointments: hasNewton ? existingApts : [...existingApts, ...missingApts],
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function downloadHtmlPdf(filename: string, bodyHtml: string, letterhead: Letterhead) {
  const container = document.createElement("div");
  container.style.padding = "28px";
  container.style.fontFamily = "Arial, sans-serif";
  container.style.color = "#0f172a";
  container.innerHTML = `
    <div style="border-top:4px solid #1f56ff;padding-top:12px;border-bottom:1px solid #cbd5e1;padding-bottom:12px;margin-bottom:18px;">
      <div style="font-size:16px;font-weight:700;color:#032952;">${letterhead.clinicName}</div>
      <div style="font-size:11px;color:#475569;margin-top:4px;">${letterhead.professionalName} • ${letterhead.council}</div>
      <div style="font-size:10px;color:#64748b;margin-top:2px;">${letterhead.phone} | ${letterhead.address}</div>
    </div>
    ${bodyHtml}
    <div style="margin-top:48px;text-align:center;">
      ${letterhead.signatureDataUrl ? `<img src="${letterhead.signatureDataUrl}" style="height:48px;margin:0 auto 4px;display:block;" />` : ""}
      <div style="width:200px;border-top:1px solid #334155;margin:0 auto;padding-top:6px;font-size:11px;font-weight:700;">${letterhead.professionalName}</div>
      <div style="font-size:10px;color:#64748b;">${letterhead.council}</div>
    </div>
  `;
  html2pdf()
    .set({
      margin: 10,
      filename,
      image: { type: "jpeg", quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
    })
    .from(container)
    .save();
}

export const AdminParticulares: React.FC = () => {
  const [state, setState] = useState<StoreState>(loadState);
  const [tab, setTab] = useState<"agenda" | "pacientes" | "profissionais" | "relatorios" | "timbrado">("agenda");
  const [selectedDate, setSelectedDate] = useState<string>(todayStr(0));
  const [selectedAptId, setSelectedAptId] = useState<string | null>(null);
  const [selectedPatientId, setSelectedPatientId] = useState<string>(state.patients[0]?.id || "");
  const [reportMonth, setReportMonth] = useState<string>(currentMonthStr());
  const [newApt, setNewApt] = useState({
    patientId: state.patients[0]?.id || "",
    professionalId: state.professionals[0]?.id || "",
    time: "10:00",
  });
  const [newProf, setNewProf] = useState({ name: "", cpf: "", phone: "", specialty: "", council: "" });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const getPatient = (id: string) => state.patients.find((p) => p.id === id);
  const getProf = (id: string) => state.professionals.find((p) => p.id === id);

  const dayApts = state.appointments
    .filter((a) => a.date === selectedDate)
    .sort((a, b) => a.time.localeCompare(b.time));
  const activeApt = state.appointments.find((a) => a.id === selectedAptId) || dayApts[0] || null;

  const conflictApt = state.appointments.find(
    (a) =>
      a.professionalId === newApt.professionalId &&
      a.date === selectedDate &&
      a.time === newApt.time
  );

  const handleAddApt = (e: React.FormEvent) => {
    e.preventDefault();
    if (conflictApt || !newApt.patientId || !newApt.professionalId) return;
    const pat = getPatient(newApt.patientId);
    const created: Appointment = {
      id: `apt-${Date.now()}`,
      patientId: newApt.patientId,
      professionalId: newApt.professionalId,
      date: selectedDate,
      time: newApt.time,
      price: pat?.sessionPrice || 180,
      materials: pat?.materialsPlan || "",
      status: "agendado",
      evolution: "",
    };
    setState((prev) => ({ ...prev, appointments: [...prev.appointments, created] }));
    setSelectedAptId(created.id);
  };

  const updateApt = (patch: Partial<Appointment>) => {
    if (!activeApt) return;
    setState((prev) => ({
      ...prev,
      appointments: prev.appointments.map((a) => (a.id === activeApt.id ? { ...a, ...patch } : a)),
    }));
  };

  const currentPatient = getPatient(selectedPatientId) || state.patients[0];

  const handleUploadAttachment = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !currentPatient) return;
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const att: Attachment = {
          id: `att-${Date.now()}`,
          name: file.name,
          size: file.size,
          uploadedAt: new Date().toLocaleDateString("pt-BR"),
          dataUrl: String(reader.result || ""),
        };
        setState((prev) => ({
          ...prev,
          patients: prev.patients.map((p) =>
            p.id === currentPatient.id ? { ...p, attachments: [...p.attachments, att] } : p
          ),
        }));
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const monthApts = currentPatient
    ? state.appointments
        .filter((a) => a.patientId === currentPatient.id && a.date.startsWith(reportMonth))
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
    : [];
  const attendedApts = monthApts.filter((a) => a.status === "compareceu" || a.status === "realizado");
  const totalCharged = attendedApts.reduce((s, a) => s + Number(a.price || 0), 0);

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div className="panel" style={{ padding: 20 }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <h1 className="panel-title" style={{ margin: 0 }}>Atendimentos Particulares, Anamnese & PDFs</h1>
            <p className="panel-sub" style={{ margin: "4px 0 0" }}>
              Agenda com bloqueio de conflito por profissional, anamnese, upload Word/PDF, evolução mensal e extrato com papel timbrado.
            </p>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {[
              { id: "agenda", label: "Agenda do Dia", icon: Calendar },
              { id: "pacientes", label: "Pacientes & Anamnese", icon: Users },
              { id: "profissionais", label: "Profissionais", icon: Stethoscope },
              { id: "relatorios", label: "Extrato & Evoluções (PDF)", icon: FileText },
              { id: "timbrado", label: "Papel Timbrado", icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as typeof tab)}
                  className={`btn btn-sm ${tab === item.id ? "btn-primary" : ""}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <Icon size={14} />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 1. AGENDA DO DIA */}
      {tab === "agenda" && (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(280px, 340px) 1fr", gap: 20 }}>
          <div className="panel" style={{ padding: 20 }}>
            <label style={{ fontSize: 12, fontWeight: 700, display: "block" }}>Selecionar Dia</label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                setSelectedAptId(null);
              }}
              style={{ width: "100%", marginTop: 6, padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}
            />

            <h3 style={{ marginTop: 18, fontSize: 14, fontWeight: 700 }}>
              Pacientes do Dia ({dayApts.length})
            </h3>
            <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
              {dayApts.map((apt) => (
                <button
                  key={apt.id}
                  type="button"
                  onClick={() => setSelectedAptId(apt.id)}
                  style={{
                    textAlign: "left",
                    padding: 12,
                    borderRadius: 10,
                    border: activeApt?.id === apt.id ? "2px solid #1f56ff" : "1px solid #e2e8f0",
                    background: activeApt?.id === apt.id ? "#eff6ff" : "#fff",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700 }}>
                    <span>{apt.time} • {getPatient(apt.patientId)?.name}</span>
                    <span style={{ textTransform: "capitalize", color: "#1f56ff" }}>{apt.status}</span>
                  </div>
                  <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>
                    {getProf(apt.professionalId)?.name} • R$ {apt.price.toFixed(2)}
                  </div>
                </button>
              ))}
              {dayApts.length === 0 && <p style={{ fontSize: 12, color: "#64748b" }}>Nenhum paciente neste dia.</p>}
            </div>

            <form onSubmit={handleAddApt} style={{ marginTop: 20, borderTop: "1px solid #e2e8f0", paddingTop: 16, display: "grid", gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Novo Agendamento no Dia</strong>
              <select
                value={newApt.patientId}
                onChange={(e) => setNewApt({ ...newApt, patientId: e.target.value })}
                style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}
              >
                {state.patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <select
                value={newApt.professionalId}
                onChange={(e) => setNewApt({ ...newApt, professionalId: e.target.value })}
                style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}
              >
                {state.professionals.map((pr) => (
                  <option key={pr.id} value={pr.id}>{pr.name} — {pr.specialty}</option>
                ))}
              </select>
              <input
                type="time"
                value={newApt.time}
                onChange={(e) => setNewApt({ ...newApt, time: e.target.value })}
                style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}
              />
              {conflictApt && (
                <div style={{ padding: 10, borderRadius: 8, background: "#fef2f2", color: "#b91c1c", fontSize: 12, fontWeight: 600 }}>
                  Bloqueado: {getProf(newApt.professionalId)?.name} já atende {getPatient(conflictApt.patientId)?.name} às {newApt.time}.
                </div>
              )}
              <button type="submit" disabled={Boolean(conflictApt)} className="btn btn-primary btn-sm">
                <Plus size={14} /> Confirmar Agendamento
              </button>
            </form>
          </div>

          {activeApt ? (
            <div className="panel" style={{ padding: 20, display: "grid", gap: 14, alignContent: "start" }}>
              <div>
                <span style={{ fontSize: 12, color: "#1f56ff", fontWeight: 700 }}>
                  {activeApt.date.split("-").reverse().join("/")} às {activeApt.time} • {getProf(activeApt.professionalId)?.name}
                </span>
                <h2 style={{ margin: "4px 0 0", fontSize: 20 }}>{getPatient(activeApt.patientId)?.name}</h2>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button type="button" onClick={() => updateApt({ status: "compareceu" })} className={`btn btn-sm ${activeApt.status === "compareceu" ? "btn-primary" : ""}`}>
                  <CheckCircle2 size={14} /> Compareceu
                </button>
                <button type="button" onClick={() => updateApt({ status: "realizado" })} className={`btn btn-sm ${activeApt.status === "realizado" ? "btn-primary" : ""}`}>
                  <Save size={14} /> Realizado
                </button>
                <button type="button" onClick={() => updateApt({ status: "faltou" })} className={`btn btn-sm ${activeApt.status === "faltou" ? "btn-primary" : ""}`}>
                  <XCircle size={14} /> Faltou
                </button>
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 700 }}>O que foi usado na sessão</label>
                <input
                  type="text"
                  value={activeApt.materials}
                  onChange={(e) => updateApt({ materials: e.target.value })}
                  style={{ width: "100%", marginTop: 4, padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 700 }}>Evolução do Atendimento (vai para o PDF mensal)</label>
                <textarea
                  rows={6}
                  value={activeApt.evolution}
                  onChange={(e) => updateApt({ evolution: e.target.value })}
                  placeholder="Descreva a evolução do paciente neste atendimento..."
                  style={{ width: "100%", marginTop: 4, padding: 10, borderRadius: 8, border: "1px solid #cbd5e1" }}
                />
              </div>
            </div>
          ) : (
            <div className="panel" style={{ padding: 24 }}>Selecione um atendimento à esquerda.</div>
          )}
        </div>
      )}

      {/* 2. PACIENTES & ANAMNESE */}
      {tab === "pacientes" && currentPatient && (
        <div className="panel" style={{ padding: 20, display: "grid", gap: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <select
                value={currentPatient.id}
                onChange={(e) => setSelectedPatientId(e.target.value)}
                style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1", fontWeight: 700 }}
              >
                {state.patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const np: Patient = {
                    id: `pat-${Date.now()}`,
                    name: "Novo Paciente",
                    cpf: "",
                    birthDate: "",
                    responsible: "",
                    phone: "",
                    sessionPrice: 180,
                    weeklyDays: [1, 3],
                    defaultTime: "09:00",
                    defaultProfessionalId: state.professionals[0]?.id || "p1",
                    materialsPlan: "",
                    anamnese: { complaint: "", history: "", medications: "", observations: "" },
                    attachments: [],
                  };
                  setState((prev) => ({ ...prev, patients: [np, ...prev.patients] }));
                  setSelectedPatientId(np.id);
                }}
              >
                <Plus size={14} /> Novo Paciente
              </button>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() =>
                downloadHtmlPdf(
                  `Anamnese_${currentPatient.name.replace(/\s+/g, "_")}.pdf`,
                  `
                    <h2 style="color:#1f56ff;font-size:15px;">FICHA CADASTRAL E ANAMNESE</h2>
                    <p><strong>Paciente:</strong> ${currentPatient.name} | <strong>CPF:</strong> ${currentPatient.cpf || "-"}</p>
                    <p><strong>Nascimento:</strong> ${currentPatient.birthDate || "-"} | <strong>Telefone:</strong> ${currentPatient.phone}</p>
                    <p><strong>Responsável:</strong> ${currentPatient.responsible || "-"} | <strong>Valor Sessão:</strong> R$ ${currentPatient.sessionPrice.toFixed(2)}</p>
                    <hr/>
                    <p><strong>Queixa Principal:</strong><br/>${currentPatient.anamnese.complaint || "-"}</p>
                    <p><strong>Histórico:</strong><br/>${currentPatient.anamnese.history || "-"}</p>
                    <p><strong>Medicações:</strong><br/>${currentPatient.anamnese.medications || "-"}</p>
                    <p><strong>Observações:</strong><br/>${currentPatient.anamnese.observations || "-"}</p>
                  `,
                  state.letterhead
                )
              }
            >
              <FileDown size={14} /> Gerar PDF da Anamnese
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
            {[
              { key: "name", label: "Nome Completo" },
              { key: "cpf", label: "CPF" },
              { key: "phone", label: "Telefone / WhatsApp" },
              { key: "birthDate", label: "Data de Nascimento", type: "date" },
              { key: "responsible", label: "Responsável" },
              { key: "sessionPrice", label: "Valor da Sessão (R$)", type: "number" },
              { key: "defaultTime", label: "Horário Padrão", type: "time" },
              { key: "materialsPlan", label: "O que vai usar com ele (Materiais)" },
            ].map((f) => (
              <div key={f.key}>
                <label style={{ fontSize: 12, fontWeight: 700 }}>{f.label}</label>
                <input
                  type={f.type || "text"}
                  value={String((currentPatient as unknown as Record<string, unknown>)[f.key] ?? "")}
                  onChange={(e) => {
                    const val = f.type === "number" ? Number(e.target.value) : e.target.value;
                    setState((prev) => ({
                      ...prev,
                      patients: prev.patients.map((p) =>
                        p.id === currentPatient.id ? { ...p, [f.key]: val } : p
                      ),
                    }));
                  }}
                  style={{ width: "100%", marginTop: 4, padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}
                />
              </div>
            ))}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, padding: 12, borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, marginRight: 6 }}>Dias na semana:</span>
              {[
                { id: 1, label: "Seg" },
                { id: 2, label: "Ter" },
                { id: 3, label: "Qua" },
                { id: 4, label: "Qui" },
                { id: 5, label: "Sex" },
                { id: 6, label: "Sáb" },
              ].map((d) => {
                const active = (currentPatient.weeklyDays || []).includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={`btn btn-sm ${active ? "btn-primary" : ""}`}
                    onClick={() =>
                      setState((prev) => ({
                        ...prev,
                        patients: prev.patients.map((p) =>
                          p.id === currentPatient.id
                            ? {
                                ...p,
                                weeklyDays: active
                                  ? p.weeklyDays.filter((x) => x !== d.id)
                                  : [...p.weeklyDays, d.id].sort(),
                              }
                            : p
                        ),
                      }))
                    }
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                const now = new Date();
                const y = now.getFullYear();
                const m = now.getMonth();
                const lastDay = new Date(y, m + 1, 0).getDate();
                const added: Appointment[] = [];
                for (let day = now.getDate(); day <= lastDay; day++) {
                  const wd = new Date(y, m, day).getDay();
                  if ((currentPatient.weeklyDays || []).includes(wd)) {
                    const ds = `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                    const busy = state.appointments.some(
                      (a) =>
                        (a.patientId === currentPatient.id && a.date === ds) ||
                        (a.professionalId === currentPatient.defaultProfessionalId &&
                          a.date === ds &&
                          a.time === currentPatient.defaultTime)
                    );
                    if (!busy) {
                      added.push({
                        id: `apt-${Date.now()}-${day}`,
                        patientId: currentPatient.id,
                        professionalId: currentPatient.defaultProfessionalId || state.professionals[0]?.id || "p1",
                        date: ds,
                        time: currentPatient.defaultTime || "08:00",
                        price: currentPatient.sessionPrice || 180,
                        materials: currentPatient.materialsPlan || "",
                        status: "agendado",
                        evolution: "",
                      });
                    }
                  }
                }
                if (added.length) {
                  setState((prev) => ({ ...prev, appointments: [...prev.appointments, ...added] }));
                }
                setTab("agenda");
              }}
            >
              <Calendar size={14} /> Gerar Agenda do Mês
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 700 }}>Queixa Principal (Anamnese)</label>
              <textarea
                rows={3}
                value={currentPatient.anamnese.complaint}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    patients: prev.patients.map((p) =>
                      p.id === currentPatient.id
                        ? { ...p, anamnese: { ...p.anamnese, complaint: e.target.value } }
                        : p
                    ),
                  }))
                }
                style={{ width: "100%", marginTop: 4, padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}
              />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 700 }}>Histórico e Observações</label>
              <textarea
                rows={3}
                value={currentPatient.anamnese.history}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    patients: prev.patients.map((p) =>
                      p.id === currentPatient.id
                        ? { ...p, anamnese: { ...p.anamnese, history: e.target.value } }
                        : p
                    ),
                  }))
                }
                style={{ width: "100%", marginTop: 4, padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}
              />
            </div>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 13 }}>Upload de Documentos (Word ou PDF)</strong>
              <label className="btn btn-sm" style={{ cursor: "pointer" }}>
                <Upload size={14} /> Anexar Word / PDF
                <input type="file" accept=".pdf,.doc,.docx" multiple onChange={handleUploadAttachment} style={{ display: "none" }} />
              </label>
            </div>
            <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
              {currentPatient.attachments.map((att) => (
                <div key={att.id} style={{ display: "flex", justifyContent: "space-between", padding: 10, borderRadius: 8, border: "1px solid #e2e8f0" }}>
                  <span><Paperclip size={14} /> {att.name} ({att.uploadedAt})</span>
                  <a href={att.dataUrl} download={att.name} className="btn btn-sm">Baixar</a>
                </div>
              ))}
              {currentPatient.attachments.length === 0 && (
                <p style={{ fontSize: 12, color: "#64748b" }}>Nenhum arquivo Word/PDF anexado ainda.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. PROFISSIONAIS */}
      {tab === "profissionais" && (
        <div className="panel" style={{ padding: 20, display: "grid", gap: 16 }}>
          <h3 style={{ margin: 0 }}>Profissionais Cadastrados</h3>
          <div style={{ display: "grid", gap: 8 }}>
            {state.professionals.map((pr) => (
              <div key={pr.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: 12, borderRadius: 10, border: "1px solid #e2e8f0" }}>
                <div>
                  <strong>{pr.name}</strong> • {pr.specialty} ({pr.council})
                  <div style={{ fontSize: 12, color: "#64748b" }}>CPF: {pr.cpf} | Tel: {pr.phone}</div>
                </div>
                {state.professionals.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      setState((prev) => ({
                        ...prev,
                        professionals: prev.professionals.filter((x) => x.id !== pr.id),
                      }))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newProf.name.trim()) return;
              setState((prev) => ({
                ...prev,
                professionals: [...prev.professionals, { id: `p-${Date.now()}`, ...newProf }],
              }));
              setNewProf({ name: "", cpf: "", phone: "", specialty: "", council: "" });
            }}
            style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, borderTop: "1px solid #e2e8f0", paddingTop: 14 }}
          >
            <input placeholder="Nome *" required value={newProf.name} onChange={(e) => setNewProf({ ...newProf, name: e.target.value })} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
            <input placeholder="CPF *" required value={newProf.cpf} onChange={(e) => setNewProf({ ...newProf, cpf: e.target.value })} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
            <input placeholder="Telefone *" required value={newProf.phone} onChange={(e) => setNewProf({ ...newProf, phone: e.target.value })} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
            <input placeholder="Especialidade" value={newProf.specialty} onChange={(e) => setNewProf({ ...newProf, specialty: e.target.value })} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
            <input placeholder="Conselho / Registro" value={newProf.council} onChange={(e) => setNewProf({ ...newProf, council: e.target.value })} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
            <button type="submit" className="btn btn-primary btn-sm"><Plus size={14} /> Cadastrar Profissional</button>
          </form>
        </div>
      )}

      {/* 4. EXTRATO & EVOLUÇÕES PDF */}
      {tab === "relatorios" && currentPatient && (
        <div className="panel" style={{ padding: 20, display: "grid", gap: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 10 }}>
              <select value={currentPatient.id} onChange={(e) => setSelectedPatientId(e.target.value)} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}>
                {state.patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input type="month" value={reportMonth} onChange={(e) => setReportMonth(e.target.value)} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  downloadHtmlPdf(
                    `Extrato_${currentPatient.name.replace(/\s+/g, "_")}_${reportMonth}.pdf`,
                    `
                      <h2 style="color:#1f56ff;font-size:15px;">EXTRATO MENSAL — ${reportMonth}</h2>
                      <p><strong>Paciente:</strong> ${currentPatient.name} | <strong>CPF:</strong> ${currentPatient.cpf || "-"}</p>
                      <p><strong>Sessões realizadas/compareceu:</strong> ${attendedApts.length}x | <strong>Total Cobrado:</strong> R$ ${totalCharged.toFixed(2)}</p>
                      <table style="width:100%;border-collapse:collapse;margin-top:12px;font-size:11px;">
                        <thead><tr style="background:#032952;color:#fff;"><th style="padding:6px;text-align:left;">Data</th><th style="padding:6px;text-align:left;">Horário</th><th style="padding:6px;text-align:left;">Status</th><th style="padding:6px;text-align:right;">Valor</th></tr></thead>
                        <tbody>
                          ${monthApts
                            .map(
                              (a) =>
                                `<tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px;">${a.date.split("-").reverse().join("/")}</td><td style="padding:6px;">${a.time}</td><td style="padding:6px;">${a.status}</td><td style="padding:6px;text-align:right;">R$ ${a.status === "compareceu" || a.status === "realizado" ? a.price.toFixed(2) : "0,00"}</td></tr>`
                            )
                            .join("")}
                        </tbody>
                      </table>
                    `,
                    state.letterhead
                  )
                }
              >
                <FileDown size={14} /> Baixar Extrato Mensal (PDF)
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  downloadHtmlPdf(
                    `Evolucoes_${currentPatient.name.replace(/\s+/g, "_")}_${reportMonth}.pdf`,
                    `
                      <h2 style="color:#1f56ff;font-size:15px;">EVOLUÇÕES DO MÊS — ${reportMonth}</h2>
                      <p><strong>Paciente:</strong> ${currentPatient.name} | <strong>CPF:</strong> ${currentPatient.cpf || "-"}</p>
                      ${monthApts
                        .map(
                          (a, i) =>
                            `<div style="margin-top:12px;padding:10px;background:#f8fafc;border-radius:6px;"><strong>${i + 1}. ${a.date.split("-").reverse().join("/")} às ${a.time} (${a.status})</strong><p style="margin:6px 0 0;font-size:11px;">${a.evolution || "Sem evolução registrada."}</p></div>`
                        )
                        .join("")}
                    `,
                    state.letterhead
                  )
                }
              >
                <FileDown size={14} /> Baixar Evoluções do Mês (PDF)
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div style={{ padding: 14, borderRadius: 10, border: "1px solid #e2e8f0" }}>
              <strong>Resumo do Extrato</strong>
              <p style={{ fontSize: 13, marginTop: 6 }}>
                Compareceu/Realizado: <strong>{attendedApts.length}x</strong> • Total Cobrado: <strong>R$ {totalCharged.toFixed(2)}</strong>
              </p>
            </div>
            <div style={{ padding: 14, borderRadius: 10, border: "1px solid #e2e8f0" }}>
              <strong>Evoluções registradas no mês</strong>
              <p style={{ fontSize: 13, marginTop: 6 }}>
                {monthApts.filter((a) => a.evolution.trim()).length} atendimento(s) com evolução preenchida.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 5. PAPEL TIMBRADO */}
      {tab === "timbrado" && (
        <div className="panel" style={{ padding: 20, display: "grid", gap: 16 }}>
          <h3 style={{ margin: 0 }}>Papel Timbrado & Assinatura para PDFs</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
            <input placeholder="Nome da Clínica" value={state.letterhead.clinicName} onChange={(e) => setState((p) => ({ ...p, letterhead: { ...p.letterhead, clinicName: e.target.value } }))} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
            <input placeholder="Profissional" value={state.letterhead.professionalName} onChange={(e) => setState((p) => ({ ...p, letterhead: { ...p.letterhead, professionalName: e.target.value } }))} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
            <input placeholder="Conselho / Registro" value={state.letterhead.council} onChange={(e) => setState((p) => ({ ...p, letterhead: { ...p.letterhead, council: e.target.value } }))} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
            <input placeholder="Telefone" value={state.letterhead.phone} onChange={(e) => setState((p) => ({ ...p, letterhead: { ...p.letterhead, phone: e.target.value } }))} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
            <input placeholder="Endereço" value={state.letterhead.address} onChange={(e) => setState((p) => ({ ...p, letterhead: { ...p.letterhead, address: e.target.value } }))} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            <label className="btn btn-sm" style={{ cursor: "pointer" }}>
              <Upload size={14} /> Enviar Logo (PNG/JPG)
              <input
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const r = new FileReader();
                  r.onload = () => setState((p) => ({ ...p, letterhead: { ...p.letterhead, logoDataUrl: String(r.result || "") } }));
                  r.readAsDataURL(file);
                }}
              />
            </label>
            <label className="btn btn-sm" style={{ cursor: "pointer" }}>
              <Upload size={14} /> Enviar Assinatura (PNG/JPG)
              <input
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const r = new FileReader();
                  r.onload = () => setState((p) => ({ ...p, letterhead: { ...p.letterhead, signatureDataUrl: String(r.result || "") } }));
                  r.readAsDataURL(file);
                }}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
