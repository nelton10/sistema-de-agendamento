/*
 * Atendimentos particulares (terapia semanal: psicologia, fisioterapia, fono...).
 *
 * Nada aqui duplica o resto do sistema: o paciente é o do cadastro (patients), a sessão é um
 * agendamento da agenda (appointments), a evolução é um registro do prontuário (clinical_notes) e
 * os arquivos são os anexos do paciente. Este módulo guarda só o que é próprio do particular:
 * a ficha (valor da sessão, dias fixos, anamnese, materiais) e a assinatura de quem atende.
 *
 * Quem vê o quê:
 * - recepção: cadastro, agenda e dinheiro. Nunca anamnese, materiais ou evolução.
 * - profissional: agenda, anamnese, materiais e evolução. Não vê o dinheiro.
 * - gestão: tudo.
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess, hasClinicalAccess } from "./auth.mjs";
import { validCpf } from "./bpa.mjs";
import { makeId, makeToken, normalizePhoneDigits, safeJsonParse } from "./db.mjs";
import {
  findAppointmentConflict,
  getActiveBreakGlass,
  isRestrictedToOwnProfessional,
  professionalCanAccessPatient,
  promotePatientStage,
} from "./routes-admin.mjs";
import { getDayOfWeekFromDateStr, getSaoPauloTodayDateStr, toSaoPauloIso } from "./routes-public.mjs";
import { audit } from "./security.mjs";
import { dispatchWebhookEvent } from "./webhooks.mjs";

const STATUS_SESSAO = new Set(["scheduled", "confirmed", "waiting", "completed", "no_show", "cancelled"]);
/** Falta e cancelamento liberam o horário; voltar para qualquer outro exige conferir a agenda de novo. */
const LIBERA_HORARIO = new Set(["no_show", "cancelled"]);
const CAMPOS_ANAMNESE = ["queixa", "historico", "medicacoes", "observacoes"];
const MAX_ASSINATURA = 400 * 1024;
const DURACAO_PADRAO = 50;

const fail = (status, error, code, details) => Object.assign(new Error(error), { status, code, details });
const texto = (v, max) => String(v ?? "").trim().slice(0, max);
const dataOk = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const horaOk = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const dataBr = (iso) => iso.slice(0, 10).split("-").reverse().join("/");

export function ensureParticularesSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS particular_fichas (
      patient_id TEXT PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      professional_id TEXT DEFAULT NULL REFERENCES professionals(id) ON DELETE SET NULL,
      session_price_cents INTEGER NOT NULL DEFAULT 0,
      duration_min INTEGER NOT NULL DEFAULT ${DURACAO_PADRAO},
      weekly_days_json TEXT NOT NULL DEFAULT '[]',
      default_time TEXT NOT NULL DEFAULT '',
      materials_plan TEXT NOT NULL DEFAULT '',
      anamnese_json TEXT NOT NULL DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_particular_fichas_clinic ON particular_fichas(clinic_id, active);
    CREATE TABLE IF NOT EXISTS assinaturas_profissionais (
      professional_id TEXT PRIMARY KEY REFERENCES professionals(id) ON DELETE CASCADE,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      mime TEXT NOT NULL,
      data BLOB NOT NULL,
      updated_at TEXT NOT NULL
    );
    -- O que já veio do navegador: importar de novo não duplica.
    CREATE TABLE IF NOT EXISTS particular_importados (
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      chave TEXT NOT NULL,
      destino TEXT NOT NULL,
      PRIMARY KEY (clinic_id, chave)
    );
  `);
  if (!db.prepare("PRAGMA table_info(appointments)").all().some((c) => c.name === "session_materials")) {
    db.exec("ALTER TABLE appointments ADD COLUMN session_materials TEXT NOT NULL DEFAULT ''");
  }
}

export function createParticularesRouter(db) {
  ensureParticularesSchema(db);
  const router = express.Router();
  router.use(createRequireAuth(db), createActiveClinicMiddleware(db));

  const rota = (fn) => (req, res, next) => {
    try {
      return fn(req, res);
    } catch (err) {
      if (err?.status) return res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
      return next(err);
    }
  };
  const transacao = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };
  const quem = (req) => req.user?.name || req.user?.email || "equipe";
  const veDinheiro = (req) => hasAccess(req, "recepcao");

  // ------------------------------------------------------------------ Fichas

  const FICHA_SELECT = `
    SELECT f.*, p.name, p.phone, p.cpf, p.birth_date, p.email, p.emergency_contact_json, pr.name AS professional_name
    FROM particular_fichas f
    JOIN patients p ON p.id = f.patient_id
    LEFT JOIN professionals pr ON pr.id = f.professional_id
  `;

  function podeVerPaciente(req, patientId) {
    if (!isRestrictedToOwnProfessional(req)) return true;
    if (db.prepare("SELECT 1 FROM particular_fichas WHERE patient_id = ? AND professional_id = ?").get(patientId, req.professionalId)) return true;
    return (
      professionalCanAccessPatient(db, req.clinic.id, req.professionalId, patientId) ||
      Boolean(getActiveBreakGlass(db, req.clinic.id, req.user?.id, patientId))
    );
  }

  function formatFicha(req, f) {
    const resp = safeJsonParse(f.emergency_contact_json, {});
    const out = {
      id: f.patient_id,
      name: f.name,
      phone: f.phone,
      cpf: f.cpf || "",
      birthDate: f.birth_date || "",
      email: f.email || "",
      responsible: { name: resp.name || "", relationship: resp.relationship || "", phone: resp.phone || "" },
      professionalId: f.professional_id || "",
      professionalName: f.professional_name || "",
      durationMin: f.duration_min,
      weeklyDays: safeJsonParse(f.weekly_days_json, []),
      defaultTime: f.default_time,
      sessionPriceCents: veDinheiro(req) ? f.session_price_cents : null,
      active: Boolean(f.active),
    };
    if (hasClinicalAccess(req)) {
      const a = safeJsonParse(f.anamnese_json, {});
      out.materialsPlan = f.materials_plan;
      out.anamnese = Object.fromEntries(CAMPOS_ANAMNESE.map((c) => [c, a[c] || ""]));
    }
    return out;
  }

  function lerFicha(req, id) {
    const f = db.prepare(`${FICHA_SELECT} WHERE f.patient_id = ? AND f.clinic_id = ? AND p.archived_at IS NULL`).get(String(id), req.clinic.id);
    if (!f) throw fail(404, "Paciente particular não encontrado.", "NOT_FOUND");
    if (!podeVerPaciente(req, f.patient_id)) throw fail(403, "Paciente fora da sua carteira.", "PROFESSIONAL_SCOPE_RESTRICTED");
    return f;
  }

  function profissionalAtivo(req, id) {
    const p = db.prepare("SELECT id, name FROM professionals WHERE id = ? AND clinic_id = ? AND active = 1").get(String(id || ""), req.clinic.id);
    if (!p) throw fail(400, "Escolha um profissional ativo da clínica.", "INVALID_PROFESSIONAL");
    return p;
  }

  /** Confere o que veio da tela e separa em colunas do paciente e da ficha. Só entra o que foi enviado. */
  function lerCorpoFicha(req, body) {
    const paciente = {};
    const ficha = {};
    if (body.name !== undefined) {
      paciente.name = texto(body.name, 140);
      if (paciente.name.length < 2) throw fail(400, "Informe o nome do paciente.", "INVALID_NAME");
    }
    if (body.phone !== undefined) {
      paciente.phone = normalizePhoneDigits(body.phone);
      if (paciente.phone.length < 10) throw fail(400, "Informe um telefone com DDD.", "INVALID_PHONE");
    }
    if (body.cpf !== undefined) {
      paciente.cpf = String(body.cpf || "").replace(/\D/g, "");
      if (paciente.cpf && !validCpf(paciente.cpf)) throw fail(400, "CPF inválido: confira os números.", "INVALID_CPF");
    }
    if (body.birthDate !== undefined) {
      paciente.birth_date = texto(body.birthDate, 10);
      if (paciente.birth_date && (!dataOk(paciente.birth_date) || paciente.birth_date > getSaoPauloTodayDateStr())) {
        throw fail(400, "Data de nascimento inválida.", "INVALID_BIRTH_DATE");
      }
    }
    if (body.email !== undefined) paciente.email = texto(body.email, 140).toLowerCase();
    if (body.professionalId !== undefined) {
      ficha.professional_id = body.professionalId ? profissionalAtivo(req, body.professionalId).id : null;
      if (isRestrictedToOwnProfessional(req) && ficha.professional_id !== req.professionalId) {
        throw fail(403, "Você só cadastra pacientes na sua própria carteira.", "PROFESSIONAL_SCOPE_RESTRICTED");
      }
    }
    if (body.durationMin !== undefined) {
      ficha.duration_min = Math.round(Number(body.durationMin));
      if (!(ficha.duration_min >= 10 && ficha.duration_min <= 480)) throw fail(400, "A sessão deve ter entre 10 minutos e 8 horas.", "INVALID_DURATION");
    }
    if (body.weeklyDays !== undefined) {
      const dias = Array.isArray(body.weeklyDays) ? body.weeklyDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
      ficha.weekly_days_json = JSON.stringify([...new Set(dias)].sort());
    }
    if (body.defaultTime !== undefined) {
      ficha.default_time = texto(body.defaultTime, 5);
      if (ficha.default_time && !horaOk(ficha.default_time)) throw fail(400, "Horário inválido.", "INVALID_TIME");
    }
    if (body.sessionPriceCents !== undefined) {
      if (!veDinheiro(req)) throw fail(403, "O valor da sessão é definido pela recepção ou pela gestão.", "ROLE_FORBIDDEN");
      ficha.session_price_cents = Math.round(Number(body.sessionPriceCents));
      if (!(ficha.session_price_cents >= 0 && ficha.session_price_cents <= 10_000_000)) throw fail(400, "Valor da sessão inválido.", "INVALID_PRICE");
    }
    if (body.materialsPlan !== undefined || body.anamnese !== undefined) {
      if (!hasClinicalAccess(req)) throw fail(403, "Anamnese e materiais são da equipe clínica.", "ROLE_FORBIDDEN");
      if (body.materialsPlan !== undefined) ficha.materials_plan = texto(body.materialsPlan, 1000);
      if (body.anamnese !== undefined) {
        ficha.anamnese_json = JSON.stringify(Object.fromEntries(CAMPOS_ANAMNESE.map((c) => [c, texto(body.anamnese?.[c], 8000)])));
      }
    }
    return { paciente, ficha };
  }

  function atualizar(tabela, chave, id, cols) {
    const nomes = Object.keys(cols);
    if (!nomes.length) return;
    db.prepare(`UPDATE ${tabela} SET ${nomes.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE ${chave} = ?`)
      .run(...nomes.map((c) => cols[c]), new Date().toISOString(), id);
  }

  /** Responsável fica no cadastro do paciente (o mesmo que o prontuário e a receita usam). */
  function gravarResponsavel(patientId, r) {
    if (!r || typeof r !== "object") return;
    const nome = texto(r.name, 140);
    const atual = safeJsonParse(db.prepare("SELECT emergency_contact_json FROM patients WHERE id = ?").get(patientId)?.emergency_contact_json, {});
    const novo = { ...atual, name: nome, relationship: texto(r.relationship, 80), phone: texto(r.phone, 30), isLegalGuardian: Boolean(nome) };
    atualizar("patients", "id", patientId, { emergency_contact_json: JSON.stringify(novo) });
  }

  function criarPaciente(req, cols) {
    const id = makeId("pat");
    const agora = new Date().toISOString();
    const historico = [{ from: null, stage: "em_tratamento", at: agora, note: "Cadastro em Particulares", by: quem(req) }];
    db.prepare(`
      INSERT INTO patients (id, clinic_id, name, phone, email, cpf, birth_date, stage, source, stage_history_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'em_tratamento', 'particular', ?, ?, ?)
    `).run(id, req.clinic.id, cols.name, cols.phone || "", cols.email || "", cols.cpf || "", cols.birth_date || "", JSON.stringify(historico), agora, agora);
    return id;
  }

  function criarFicha(req, patientId, cols) {
    const agora = new Date().toISOString();
    db.prepare(`
      INSERT INTO particular_fichas (patient_id, clinic_id, created_at, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(patient_id) DO UPDATE SET active = 1, updated_at = excluded.updated_at
    `).run(patientId, req.clinic.id, agora, agora);
    atualizar("particular_fichas", "patient_id", patientId, cols);
  }

  router.get("/particulares/pacientes", rota((req, res) => {
    const rows = db.prepare(`${FICHA_SELECT} WHERE f.clinic_id = ? AND f.active = 1 AND p.archived_at IS NULL ORDER BY p.name COLLATE NOCASE`).all(req.clinic.id);
    return res.json({ patients: rows.filter((f) => podeVerPaciente(req, f.patient_id)).map((f) => formatFicha(req, f)) });
  }));

  router.post("/particulares/pacientes", rota((req, res) => {
    const body = req.body || {};
    const { paciente, ficha } = lerCorpoFicha(req, body);
    // Quem atende e não escolheu ninguém cadastra para si: é a própria carteira.
    if (ficha.professional_id === undefined && req.professionalId && !hasAccess(req, "recepcao")) ficha.professional_id = req.professionalId;
    let patientId = body.patientId ? String(body.patientId) : "";
    if (patientId) {
      const existe = db.prepare("SELECT id FROM patients WHERE id = ? AND clinic_id = ? AND archived_at IS NULL").get(patientId, req.clinic.id);
      if (!existe || !podeVerPaciente(req, patientId)) throw fail(404, "Paciente não encontrado.", "NOT_FOUND");
      if (db.prepare("SELECT 1 FROM particular_fichas WHERE patient_id = ? AND active = 1").get(patientId)) {
        throw fail(409, "Este paciente já está em Particulares.", "ALREADY_EXISTS");
      }
    } else {
      if (!paciente.name) throw fail(400, "Informe o nome do paciente.", "INVALID_NAME");
      if (!paciente.phone) throw fail(400, "Informe um telefone com DDD.", "INVALID_PHONE");
      // Irmãos usam o telefone do mesmo responsável: avisa, e a pessoa decide.
      const mesmo = db.prepare("SELECT id, name FROM patients WHERE clinic_id = ? AND phone = ? AND archived_at IS NULL LIMIT 1").get(req.clinic.id, paciente.phone);
      if (mesmo && !body.samePhoneOk) {
        throw fail(409, `Este telefone já é de ${mesmo.name}.`, "PHONE_IN_USE", { existing: mesmo });
      }
    }
    transacao(() => {
      if (patientId) atualizar("patients", "id", patientId, paciente);
      else patientId = criarPaciente(req, paciente);
      criarFicha(req, patientId, ficha);
      gravarResponsavel(patientId, body.responsible);
    });
    audit(db, req, "particular.ficha_criada", { status: 201, meta: { patientId } });
    return res.status(201).json({ patient: formatFicha(req, lerFicha(req, patientId)) });
  }));

  router.put("/particulares/pacientes/:id", rota((req, res) => {
    const f = lerFicha(req, req.params.id);
    const body = req.body || {};
    const { paciente, ficha } = lerCorpoFicha(req, body);
    transacao(() => {
      atualizar("patients", "id", f.patient_id, paciente);
      atualizar("particular_fichas", "patient_id", f.patient_id, ficha);
      gravarResponsavel(f.patient_id, body.responsible);
    });
    audit(db, req, "particular.ficha_alterada", { status: 200, meta: { patientId: f.patient_id, campos: Object.keys(body).slice(0, 30) } });
    return res.json({ patient: formatFicha(req, lerFicha(req, f.patient_id)) });
  }));

  /** Tira da lista de Particulares. O paciente, as sessões e o prontuário continuam no sistema. */
  router.delete("/particulares/pacientes/:id", rota((req, res) => {
    if (!hasAccess(req, "recepcao")) throw fail(403, "Só a recepção ou a gestão tira da lista.", "ROLE_FORBIDDEN");
    const f = lerFicha(req, req.params.id);
    atualizar("particular_fichas", "patient_id", f.patient_id, { active: 0 });
    audit(db, req, "particular.ficha_encerrada", { status: 200, meta: { patientId: f.patient_id } });
    return res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Sessões

  const SESSAO_SELECT = `
    SELECT a.*, p.name AS patient_name, p.phone AS patient_phone, pr.name AS professional_name,
      (SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t
        WHERE t.appointment_id = a.id AND t.type = 'income' AND t.status = 'paid') AS paid_cents
    FROM appointments a
    JOIN particular_fichas f ON f.patient_id = a.patient_id
    JOIN patients p ON p.id = a.patient_id
    LEFT JOIN professionals pr ON pr.id = a.professional_id
    WHERE a.clinic_id = ? AND a.kind != 'block'
  `;

  const textoDaNota = (n) => {
    const partes = [["", n.content], ["Subjetivo: ", n.subjective], ["Objetivo: ", n.objective], ["Avaliação: ", n.assessment], ["Plano: ", n.plan]];
    return partes.filter(([, t]) => String(t || "").trim()).map(([r, t]) => `${r}${String(t).trim()}`).join("\n");
  };

  function formatSessao(req, a) {
    const out = {
      id: a.id,
      patientId: a.patient_id,
      patientName: a.patient_name,
      patientPhone: a.patient_phone,
      professionalId: a.professional_id,
      professionalName: a.professional_name || "",
      date: a.starts_at.slice(0, 10),
      time: a.starts_at.slice(11, 16),
      endTime: a.ends_at.slice(11, 16),
      durationMin: a.duration_min,
      status: a.status,
      priceCents: veDinheiro(req) ? a.price_cents : null,
      paidCents: veDinheiro(req) ? Number(a.paid_cents || 0) : null,
    };
    if (hasClinicalAccess(req)) {
      out.materials = a.session_materials;
      out.evolucoes = db
        .prepare(`
          SELECT n.*, pr.registry AS registry FROM clinical_notes n
          LEFT JOIN professionals pr ON pr.id = n.professional_id
          WHERE n.appointment_id = ? AND n.clinic_id = ? AND n.note_type IN ('evolution', 'amendment')
          ORDER BY n.created_at
        `)
        .all(a.id, a.clinic_id)
        .map((n) => ({
          id: n.id,
          draft: n.status === "draft",
          mine: (n.professional_id || null) === (req.professionalId || null),
          amendment: n.note_type === "amendment",
          reason: n.amendment_reason || "",
          text: textoDaNota(n),
          author: n.author_name || "",
          registry: n.registry || "",
        }))
        .filter((n) => n.text);
    }
    return out;
  }

  function lerSessao(req, id) {
    const a = db.prepare(`${SESSAO_SELECT} AND a.id = ?`).get(req.clinic.id, String(id));
    if (!a) throw fail(404, "Sessão não encontrada.", "NOT_FOUND");
    if (isRestrictedToOwnProfessional(req) && a.professional_id !== req.professionalId) {
      throw fail(403, "Esta sessão é de outro profissional.", "PROFESSIONAL_SCOPE_RESTRICTED");
    }
    return a;
  }

  /** Recepção e gestão marcam para qualquer um; quem atende marca só na própria agenda. */
  function exigirAgenda(req, professionalId) {
    if (hasAccess(req, "recepcao")) return;
    if (req.clinicAccesses?.has("profissional") && professionalId === req.professionalId) return;
    throw fail(403, "Você só marca sessões na sua própria agenda.", "ROLE_FORBIDDEN");
  }

  function intervalo(date, time, durationMin) {
    if (!dataOk(date) || !horaOk(time)) throw fail(400, "Informe data e horário válidos.", "INVALID_START_TIME");
    const inicio = toSaoPauloIso(`${date}T${time}:00-03:00`);
    return { inicio, fim: toSaoPauloIso(new Date(Date.parse(inicio) + durationMin * 60_000)) };
  }

  const conflitoEm = (req, professionalId, { inicio, fim }, ignorar = null) =>
    findAppointmentConflict(db, req.clinic.id, professionalId, inicio, fim, ignorar).conflict || null;

  function exigirHorarioLivre(req, prof, quando, ignorar) {
    const c = conflitoEm(req, prof.id, quando, ignorar);
    if (!c) return;
    throw fail(
      409,
      `${prof.name} já tem ${c.kind === "block" ? "um bloqueio" : `horário com ${c.patient_name || c.title}`} das ${c.starts_at.slice(11, 16)} às ${c.ends_at.slice(11, 16)}.`,
      "SLOT_CONFLICT",
    );
  }

  function inserirSessao(req, { patientId, professionalId, inicio, fim, durationMin, priceCents, materials, status = "scheduled" }) {
    const id = makeId("apt");
    const agora = new Date().toISOString();
    db.prepare(`
      INSERT INTO appointments (
        id, clinic_id, patient_id, professional_id, kind, title, starts_at, ends_at, duration_min, status,
        price_cents, deposit_cents, deposit_status, confirm_token, triage_token, channel, session_materials, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'consultation', 'Sessão particular', ?, ?, ?, ?, ?, 0, 'none', ?, ?, 'particular', ?, ?, ?)
    `).run(id, req.clinic.id, patientId, professionalId, inicio, fim, durationMin, status, priceCents, `cnf_${makeToken(12)}`, `trg_${makeToken(12)}`, materials || "", agora, agora);
    return id;
  }

  const avisarCriada = (req, f, professionalId, id, inicio) =>
    void dispatchWebhookEvent(db, req.clinic.id, "appointment.created", {
      appointmentId: id,
      patientId: f.patient_id,
      patientName: f.name,
      professionalId,
      startsAt: inicio,
      status: "scheduled",
      depositCents: 0,
      depositStatus: "none",
    });

  router.get("/particulares/sessoes", rota((req, res) => {
    const from = texto(req.query.from, 10);
    const to = texto(req.query.to, 10) || from;
    if (!dataOk(from) || !dataOk(to) || to < from) throw fail(400, "Período inválido.", "INVALID_RANGE");
    if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) throw fail(400, "Consulte no máximo um ano por vez.", "INVALID_RANGE");
    const cond = ["a.starts_at >= ?", "a.starts_at <= ?", "a.status != 'cancelled'"];
    const params = [`${from}T00:00:00`, `${to}T23:59:59`];
    if (req.query.patientId) {
      cond.push("a.patient_id = ?");
      params.push(String(req.query.patientId));
    }
    if (isRestrictedToOwnProfessional(req)) {
      cond.push("a.professional_id = ?");
      params.push(req.professionalId);
    }
    const rows = db.prepare(`${SESSAO_SELECT} AND ${cond.join(" AND ")} ORDER BY a.starts_at LIMIT 2000`).all(req.clinic.id, ...params);
    return res.json({ sessions: rows.map((a) => formatSessao(req, a)) });
  }));

  router.post("/particulares/sessoes", rota((req, res) => {
    const body = req.body || {};
    const f = lerFicha(req, body.patientId);
    const prof = profissionalAtivo(req, body.professionalId || f.professional_id);
    exigirAgenda(req, prof.id);
    const quando = intervalo(texto(body.date, 10), texto(body.time, 5), f.duration_min);
    const id = transacao(() => {
      exigirHorarioLivre(req, prof, quando);
      return inserirSessao(req, { patientId: f.patient_id, professionalId: prof.id, ...quando, durationMin: f.duration_min, priceCents: f.session_price_cents, materials: f.materials_plan });
    });
    avisarCriada(req, f, prof.id, id, quando.inicio);
    return res.status(201).json({ session: formatSessao(req, lerSessao(req, id)) });
  }));

  /** Marca as sessões do mês nos dias fixos da ficha. O que não couber volta com o motivo. */
  router.post("/particulares/sessoes/gerar", rota((req, res) => {
    const body = req.body || {};
    const mes = texto(body.month, 7);
    if (!dataOk(`${mes}-01`)) throw fail(400, "Escolha o mês.", "INVALID_MONTH");
    const f = lerFicha(req, body.patientId);
    const dias = safeJsonParse(f.weekly_days_json, []);
    if (!dias.length || !f.default_time) throw fail(400, "Preencha na ficha os dias da semana e o horário.", "MISSING_SCHEDULE");
    if (!f.professional_id) throw fail(400, "Escolha na ficha quem atende este paciente.", "INVALID_PROFESSIONAL");
    const prof = profissionalAtivo(req, f.professional_id);
    exigirAgenda(req, prof.id);

    const [ano, m] = mes.split("-").map(Number);
    const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
    const criadas = [];
    const puladas = [];
    transacao(() => {
      for (let d = 1; d <= ultimo; d += 1) {
        const date = `${mes}-${String(d).padStart(2, "0")}`;
        if (!dias.includes(getDayOfWeekFromDateStr(date))) continue;
        const quando = intervalo(date, f.default_time, f.duration_min);
        if (Date.parse(quando.inicio) < Date.now()) continue;
        const jaTem = db
          .prepare("SELECT 1 FROM appointments WHERE clinic_id = ? AND patient_id = ? AND substr(starts_at, 1, 10) = ? AND status != 'cancelled'")
          .get(req.clinic.id, f.patient_id, date);
        if (jaTem) {
          puladas.push({ date, reason: "já tem sessão neste dia" });
          continue;
        }
        const c = conflitoEm(req, prof.id, quando);
        if (c) {
          puladas.push({ date, reason: `${prof.name} ocupado às ${c.starts_at.slice(11, 16)}${c.patient_name ? ` com ${c.patient_name}` : ""}` });
          continue;
        }
        const id = inserirSessao(req, { patientId: f.patient_id, professionalId: prof.id, ...quando, durationMin: f.duration_min, priceCents: f.session_price_cents, materials: f.materials_plan });
        criadas.push({ id, date, inicio: quando.inicio });
      }
    });
    for (const s of criadas) avisarCriada(req, f, prof.id, s.id, s.inicio);
    return res.status(201).json({ created: criadas.map((s) => s.date), skipped: puladas });
  }));

  router.patch("/particulares/sessoes/:id", rota((req, res) => {
    const a = lerSessao(req, req.params.id);
    const body = req.body || {};
    const cols = {};
    const agora = new Date().toISOString();

    if (body.materials !== undefined) {
      if (!hasClinicalAccess(req)) throw fail(403, "Materiais da sessão são da equipe clínica.", "ROLE_FORBIDDEN");
      cols.session_materials = texto(body.materials, 1000);
    }
    if (body.priceCents !== undefined) {
      if (!veDinheiro(req)) throw fail(403, "O valor é definido pela recepção ou pela gestão.", "ROLE_FORBIDDEN");
      cols.price_cents = Math.round(Number(body.priceCents));
      if (!(cols.price_cents >= 0 && cols.price_cents <= 10_000_000)) throw fail(400, "Valor inválido.", "INVALID_PRICE");
    }

    const mudaHorario = body.date !== undefined || body.time !== undefined || body.professionalId !== undefined;
    let prof = { id: a.professional_id, name: a.professional_name || "O profissional" };
    let quando = { inicio: a.starts_at, fim: a.ends_at };
    if (mudaHorario) {
      if (a.status === "completed") throw fail(409, "Sessão já realizada não muda de horário.", "INVALID_STATE");
      if (body.professionalId !== undefined) prof = profissionalAtivo(req, body.professionalId);
      exigirAgenda(req, a.professional_id);
      exigirAgenda(req, prof.id);
      quando = intervalo(texto(body.date ?? a.starts_at.slice(0, 10), 10), texto(body.time ?? a.starts_at.slice(11, 16), 5), a.duration_min);
      Object.assign(cols, { professional_id: prof.id, starts_at: quando.inicio, ends_at: quando.fim });
    }

    let status = a.status;
    if (body.status !== undefined && body.status !== a.status) {
      status = String(body.status);
      if (!STATUS_SESSAO.has(status)) throw fail(400, "Situação inválida.", "INVALID_STATUS");
      if (["waiting", "completed", "no_show"].includes(status) && quando.inicio.slice(0, 10) > getSaoPauloTodayDateStr()) {
        throw fail(409, `Esta sessão é do dia ${dataBr(quando.inicio)} e ainda não aconteceu.`, "SESSION_IN_FUTURE");
      }
      if (status === "cancelled") {
        if (Number(a.paid_cents) > 0) throw fail(409, "Esta sessão já tem pagamento. Resolva no Financeiro antes de cancelar.", "HAS_PAYMENT");
        if (db.prepare("SELECT 1 FROM clinical_notes WHERE appointment_id = ? AND status != 'draft'").get(a.id)) {
          throw fail(409, "Esta sessão já tem evolução finalizada e não pode ser cancelada.", "HAS_NOTE");
        }
      }
      cols.status = status;
      if (status === "waiting") cols.checked_in_at = a.checked_in_at || agora;
      cols.finished_at = status === "completed" ? agora : null;
    }

    transacao(() => {
      const voltaAOcupar = LIBERA_HORARIO.has(a.status) && !LIBERA_HORARIO.has(status);
      if ((mudaHorario && !LIBERA_HORARIO.has(status)) || voltaAOcupar) exigirHorarioLivre(req, prof, quando, a.id);
      atualizar("appointments", "id", a.id, cols);
      if (cols.status === "completed") {
        atualizar("patients", "id", a.patient_id, { last_visit_at: quando.inicio });
        promotePatientStage(db, a.patient_id, "em_tratamento", "Sessão particular realizada", quem(req));
      }
    });
    if (cols.status) void dispatchWebhookEvent(db, req.clinic.id, `appointment.${status}`, { appointmentId: a.id, patientId: a.patient_id, status });
    return res.json({ session: formatSessao(req, lerSessao(req, a.id)) });
  }));

  // ------------------------------------------------------------------ Papel timbrado

  /** A assinatura só vai para o próprio dono ou para a gestão: ninguém mais assina por ele. */
  const podeAssinar = (req, professionalId) => Boolean(req.clinicAccesses?.has("gestao") || (req.professionalId && req.professionalId === professionalId));

  router.get("/timbrado", rota((req, res) => {
    const c = db.prepare("SELECT name, phone, whatsapp, email, address, city, state, cnpj, logo_url FROM clinics WHERE id = ?").get(req.clinic.id);
    const profs = db
      .prepare(`
        SELECT pr.id, pr.name, pr.role, pr.registry, s.mime, s.data FROM professionals pr
        LEFT JOIN assinaturas_profissionais s ON s.professional_id = pr.id
        WHERE pr.clinic_id = ? AND pr.active = 1 ORDER BY pr.created_at
      `)
      .all(req.clinic.id);
    return res.json({
      me: { name: quem(req), professionalId: req.professionalId || "" },
      clinic: {
        name: c.name,
        phone: c.phone || c.whatsapp || "",
        email: c.email || "",
        address: [c.address, [c.city, c.state].filter(Boolean).join("/")].filter(Boolean).join(" · "),
        cnpj: c.cnpj || "",
        logoUrl: c.logo_url || "",
      },
      professionals: profs.map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        registry: p.registry || "",
        canSign: podeAssinar(req, p.id),
        signature: p.data && podeAssinar(req, p.id) ? `data:${p.mime};base64,${Buffer.from(p.data).toString("base64")}` : "",
      })),
    });
  }));

  router.put("/timbrado/assinatura/:professionalId", rota((req, res) => {
    const prof = profissionalAtivo(req, req.params.professionalId);
    if (!podeAssinar(req, prof.id)) throw fail(403, "Cada profissional envia a própria assinatura.", "ROLE_FORBIDDEN");
    const buf = Buffer.from(String(req.body?.dataBase64 || ""), "base64");
    const png = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const jpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (!png && !jpg) throw fail(400, "Envie a assinatura em PNG ou JPG.", "INVALID_FILE");
    if (buf.length > MAX_ASSINATURA) throw fail(400, "A imagem da assinatura deve ter até 400 KB.", "INVALID_FILE");
    db.prepare(`
      INSERT INTO assinaturas_profissionais (professional_id, clinic_id, mime, data, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(professional_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at
    `).run(prof.id, req.clinic.id, png ? "image/png" : "image/jpeg", buf, new Date().toISOString());
    audit(db, req, "professional.assinatura_enviada", { status: 200, meta: { professionalId: prof.id } });
    return res.json({ ok: true });
  }));

  router.delete("/timbrado/assinatura/:professionalId", rota((req, res) => {
    const id = String(req.params.professionalId);
    if (!podeAssinar(req, id)) throw fail(403, "Cada profissional cuida da própria assinatura.", "ROLE_FORBIDDEN");
    db.prepare("DELETE FROM assinaturas_profissionais WHERE professional_id = ? AND clinic_id = ?").run(id, req.clinic.id);
    audit(db, req, "professional.assinatura_removida", { status: 200, meta: { professionalId: id } });
    return res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Importar do navegador

  /**
   * A primeira versão desta tela guardava tudo no navegador. Aqui esses dados entram no banco.
   * Pode repetir: o que já entrou é reconhecido. Os anexos sobem depois, pela rota de anexos.
   */
  router.post("/particulares/importar", rota((req, res) => {
    if (!req.clinicAccesses?.has("gestao")) throw fail(403, "Só a gestão importa os dados do navegador.", "ROLE_FORBIDDEN");
    const pacientes = Array.isArray(req.body?.patients) ? req.body.patients.slice(0, 500) : [];
    const sessoes = Array.isArray(req.body?.appointments) ? req.body.appointments.slice(0, 10_000) : [];
    if (!pacientes.length) throw fail(400, "Escolha ao menos um paciente para importar.", "EMPTY");
    const avisos = [];
    const mapa = new Map();
    let novasSessoes = 0;

    const jaVeio = (chave) => db.prepare("SELECT destino FROM particular_importados WHERE clinic_id = ? AND chave = ?").get(req.clinic.id, chave)?.destino;
    const marcar = (chave, destino) => db.prepare("INSERT INTO particular_importados (clinic_id, chave, destino) VALUES (?, ?, ?)").run(req.clinic.id, chave, destino);

    transacao(() => {
      for (const p of pacientes) {
        const nome = texto(p.name, 140);
        if (nome.length < 2) {
          avisos.push("Um paciente sem nome ficou de fora.");
          continue;
        }
        const chave = `pac:${texto(p.oldId, 60)}|${nome.toLowerCase()}`;
        const anterior = jaVeio(chave);
        if (anterior && db.prepare("SELECT 1 FROM patients WHERE id = ?").get(anterior)) {
          mapa.set(String(p.oldId), { id: anterior, chave });
          continue;
        }
        const cpfCru = String(p.cpf || "").replace(/\D/g, "");
        const cpf = validCpf(cpfCru) ? cpfCru : "";
        if (cpfCru && !cpf) avisos.push(`${nome}: o CPF não confere e ficou em branco.`);
        const phone = normalizePhoneDigits(p.phone || "");
        const limpo = `replace(replace(replace(cpf, '.', ''), '-', ''), ' ', '')`;
        const mesmo =
          (cpf && db.prepare(`SELECT id FROM patients WHERE clinic_id = ? AND ${limpo} = ? AND archived_at IS NULL`).get(req.clinic.id, cpf)) ||
          (phone && db.prepare("SELECT id FROM patients WHERE clinic_id = ? AND phone = ? AND name = ? COLLATE NOCASE AND archived_at IS NULL").get(req.clinic.id, phone, nome));
        const birth = texto(p.birthDate, 10);
        const id = mesmo?.id || criarPaciente(req, { name: nome, phone, cpf, birth_date: dataOk(birth) ? birth : "" });
        const temFicha = db.prepare("SELECT 1 FROM particular_fichas WHERE patient_id = ?").get(id);
        if (temFicha) avisos.push(`${nome}: já tinha ficha no sistema. Ela foi mantida e só as sessões entraram.`);
        const { ficha } = lerCorpoFicha(req, {
          professionalId: p.professionalId || "",
          sessionPriceCents: Math.max(0, Math.min(10_000_000, Math.round(Number(p.sessionPriceCents) || 0))),
          durationMin: Math.max(10, Math.min(480, Math.round(Number(req.body.durationMin) || DURACAO_PADRAO))),
          weeklyDays: p.weeklyDays,
          defaultTime: horaOk(String(p.defaultTime || "")) ? p.defaultTime : "",
          materialsPlan: p.materialsPlan,
          anamnese: p.anamnese,
        });
        criarFicha(req, id, temFicha ? {} : ficha);
        if (p.responsible && !mesmo) gravarResponsavel(id, { name: p.responsible });
        if (anterior) db.prepare("DELETE FROM particular_importados WHERE clinic_id = ? AND chave = ?").run(req.clinic.id, chave);
        marcar(chave, id);
        mapa.set(String(p.oldId), { id, chave });
      }

      const STATUS = { agendado: "scheduled", compareceu: "completed", realizado: "completed", faltou: "no_show" };
      for (const s of sessoes) {
        const pac = mapa.get(String(s.patientOldId));
        const chave = pac && `ses:${pac.chave}|${texto(s.oldId, 60)}`;
        if (!pac || jaVeio(chave)) continue;
        const date = texto(s.date, 10);
        const time = texto(s.time, 5);
        if (!dataOk(date) || !horaOk(time)) {
          avisos.push(`Uma sessão com data ou horário inválido ficou de fora (${date || "sem data"}).`);
          continue;
        }
        const prof = profissionalAtivo(req, s.professionalId);
        const f = db.prepare("SELECT duration_min FROM particular_fichas WHERE patient_id = ?").get(pac.id);
        const quando = intervalo(date, time, f.duration_min);
        const status = STATUS[s.status] || "scheduled";
        // O passado entra como aconteceu; só o que ainda vai ocupar a agenda precisa de horário livre.
        if (status === "scheduled" && date >= getSaoPauloTodayDateStr() && conflitoEm(req, prof.id, quando)) {
          avisos.push(`Sessão de ${dataBr(date)} às ${time} ficou de fora: ${prof.name} já tem horário marcado.`);
          continue;
        }
        const id = inserirSessao(req, {
          patientId: pac.id,
          professionalId: prof.id,
          ...quando,
          durationMin: f.duration_min,
          priceCents: Math.max(0, Math.min(10_000_000, Math.round(Number(s.priceCents) || 0))),
          materials: texto(s.materials, 1000),
          status,
        });
        const evolucao = texto(s.evolution, 8000);
        if (evolucao) {
          const agora = new Date().toISOString();
          db.prepare(`
            INSERT INTO clinical_notes (id, clinic_id, patient_id, appointment_id, author_name, note_type, title, content, status, finalized_at, finalized_by_user_id, encounter_at, created_at)
            VALUES (?, ?, ?, ?, ?, 'evolution', 'Evolução importada do navegador', ?, 'finalized', ?, ?, ?, ?)
          `).run(makeId("note"), req.clinic.id, pac.id, id, `${quem(req)} (importação)`.slice(0, 120), evolucao, agora, req.user.id, quando.inicio, agora);
        }
        if (status === "completed") {
          db.prepare("UPDATE patients SET last_visit_at = ? WHERE id = ? AND COALESCE(last_visit_at, '') < ?").run(quando.inicio, pac.id, quando.inicio);
        }
        marcar(chave, id);
        novasSessoes += 1;
      }
    });
    audit(db, req, "particular.importado_do_navegador", { status: 201, meta: { pacientes: mapa.size, sessoes: novasSessoes } });
    return res.status(201).json({
      patients: [...mapa].map(([oldId, p]) => ({ oldId, patientId: p.id })),
      sessions: novasSessoes,
      warnings: avisos,
    });
  }));

  return router;
}
