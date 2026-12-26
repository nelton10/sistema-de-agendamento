#!/usr/bin/env node
/**
 * Testes de Particulares (fichas, sessões, assinatura, importação do navegador, LGPD).
 * Roda sozinho, num banco temporário: npm run test:particulares
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "particulares-"));
process.env.PULSO_SECRET_KEY_FILE = path.join(tmp, ".secret.key");
process.env.PULSO_QUIET_SEED = "1";
const { createApp } = await import("../server/index.mjs");
const { createSession } = await import("../server/auth.mjs");
const { getSaoPauloTodayDateStr, addDaysToDateStr, getDayOfWeekFromDateStr } = await import("../server/routes-public.mjs");

const { app, db } = createApp({
  dbPath: path.join(tmp, "t.sqlite"),
  silent: true,
  whatsappDir: path.join(tmp, "wa"),
  examesDir: path.join(tmp, "exames"),
  midiaDir: path.join(tmp, "midia"),
});
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

let passou = 0;
let falhou = 0;
async function test(nome, fn) {
  try {
    await fn();
    passou += 1;
    console.log(`  [OK] ${nome}`);
  } catch (err) {
    falhou += 1;
    console.error(`  [FAIL] ${nome}\n${err?.stack || err}`);
  }
}

// ---- Clínica de teste com uma pessoa de cada equipe (sessão direta, sem gastar tempo com senha)
const agora = new Date().toISOString();
const CLI = "cli_teste";
db.prepare("INSERT INTO clinics (id, slug, name, specialty, created_at, updated_at) VALUES (?, 'teste', 'Clínica Teste', 'Terapias', ?, ?)").run(CLI, agora, agora);
for (const [id, nome] of [["prof_isa", "Dra. Isa"], ["prof_dan", "Dr. Danton"]]) {
  db.prepare("INSERT INTO professionals (id, clinic_id, name, role, registry, created_at) VALUES (?, ?, ?, 'Terapeuta', 'CRP-CE 1', ?)").run(id, CLI, nome, agora);
}
function pessoa(id, acessos, prof = null, clinica = CLI) {
  db.prepare("INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, 'x', ?, 'admin', ?)").run(id, `${id}@t.com`, id, agora);
  db.prepare("INSERT INTO clinic_members (clinic_id, user_id, role, accesses, professional_id, created_at) VALUES (?, ?, 'atendente', ?, ?, ?)").run(clinica, id, acessos, prof, agora);
  const { rawToken } = createSession(db, id, { headers: {}, ip: "127.0.0.1", socket: {} });
  return async (method, url, body) => {
    const r = await fetch(BASE + url, {
      method,
      headers: { "Content-Type": "application/json", Cookie: `pulso_session=${rawToken}`, "X-Clinic-Id": clinica },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* arquivo */ }
    return { status: r.status, json, text, headers: r.headers };
  };
}
const dono = pessoa("dono", "gestao");
const recepcao = pessoa("rec", "recepcao");
const isa = pessoa("isa", "profissional", "prof_isa");
const danton = pessoa("dan", "profissional", "prof_dan");
const enfermagem = pessoa("enf", "enfermagem");
db.prepare("INSERT INTO clinics (id, slug, name, specialty, created_at, updated_at) VALUES ('cli_outra', 'outra', 'Outra', 'Terapias', ?, ?)").run(agora, agora);
const outra = pessoa("fora", "gestao", null, "cli_outra");

const hoje = getSaoPauloTodayDateStr();
const amanha = addDaysToDateStr(hoje, 1);
const ANAMNESE = { queixa: "Dificuldade de fala", historico: "Desde os 3 anos", medicacoes: "Nenhuma", observacoes: "Gosta de música" };
const P = "/api/admin/particulares";
let rafael;

try {
  await test("Ficha: gestão cadastra; CPF, telefone e nascimento errados são recusados", async () => {
    const base = { name: "Rafael Mendes", phone: "(47) 99911-2233", professionalId: "prof_isa", sessionPriceCents: 18000, durationMin: 60, weeklyDays: [1, 3], defaultTime: "07:00" };
    assert.equal((await dono("POST", `${P}/pacientes`, { ...base, cpf: "123.456.789-00" })).json.code, "INVALID_CPF");
    assert.equal((await dono("POST", `${P}/pacientes`, { ...base, phone: "123" })).json.code, "INVALID_PHONE");
    assert.equal((await dono("POST", `${P}/pacientes`, { ...base, birthDate: "2020-02-31" })).json.code, "INVALID_BIRTH_DATE");
    assert.equal((await dono("POST", `${P}/pacientes`, { ...base, professionalId: "prof_x" })).json.code, "INVALID_PROFESSIONAL");
    const r = await dono("POST", `${P}/pacientes`, { ...base, cpf: "529.982.247-25", birthDate: "2018-05-14", responsible: { name: "Mariana Mendes", relationship: "Mãe", phone: "47999112233" }, materialsPlan: "Prancha PECS", anamnese: ANAMNESE });
    assert.equal(r.status, 201, r.text);
    rafael = r.json.patient;
    assert.deepEqual(rafael.anamnese, ANAMNESE);
    assert.equal(rafael.responsible.name, "Mariana Mendes");
    assert.equal(db.prepare("SELECT stage FROM patients WHERE id = ?").get(rafael.id).stage, "em_tratamento", "é o mesmo cadastro de pacientes");
  });

  await test("Irmãos: telefone repetido avisa e só entra se a pessoa confirmar", async () => {
    const irmao = { name: "Bia Mendes", phone: "47999112233", professionalId: "prof_dan", sessionPriceCents: 19000, weeklyDays: [1], defaultTime: "07:30" };
    const aviso = await recepcao("POST", `${P}/pacientes`, irmao);
    assert.equal(aviso.status, 409);
    assert.equal(aviso.json.code, "PHONE_IN_USE");
    assert.equal(aviso.json.details.existing.id, rafael.id);
    assert.equal((await recepcao("POST", `${P}/pacientes`, { ...irmao, samePhoneOk: true })).status, 201);
  });

  await test("Permissões: recepção não vê nem grava dado clínico; profissional não vê dinheiro; enfermagem e outra clínica ficam fora", async () => {
    const lista = await recepcao("GET", `${P}/pacientes`);
    assert.equal(lista.status, 200);
    assert.ok(!lista.text.includes("Dificuldade de fala") && !lista.text.includes("PECS"), "anamnese não sai para a recepção");
    assert.equal(lista.json.patients.find((p) => p.id === rafael.id).sessionPriceCents, 18000);
    assert.equal((await recepcao("PUT", `${P}/pacientes/${rafael.id}`, { anamnese: ANAMNESE })).status, 403);
    assert.equal((await recepcao("PUT", `${P}/pacientes/${rafael.id}`, { email: "mae@x.com" })).status, 200);
    const doIsa = await isa("GET", `${P}/pacientes`);
    assert.equal(doIsa.json.patients.find((p) => p.id === rafael.id).sessionPriceCents, null);
    assert.equal(doIsa.json.patients.find((p) => p.id === rafael.id).anamnese.queixa, ANAMNESE.queixa);
    assert.equal((await isa("PUT", `${P}/pacientes/${rafael.id}`, { sessionPriceCents: 1 })).status, 403);
    assert.equal((await enfermagem("GET", `${P}/pacientes`)).status, 403);
    assert.equal((await outra("GET", `${P}/pacientes`)).json.patients.length, 0);
    assert.equal((await outra("PUT", `${P}/pacientes/${rafael.id}`, { name: "Invasor" })).status, 404);
  });

  let sessao;
  await test("Conflito: bloqueia sobreposição de horário, não só o horário idêntico", async () => {
    const r = await recepcao("POST", `${P}/sessoes`, { patientId: rafael.id, date: amanha, time: "10:00" });
    assert.equal(r.status, 201, r.text);
    sessao = r.json.session;
    assert.equal(sessao.endTime, "11:00");
    const meio = await recepcao("POST", `${P}/sessoes`, { patientId: rafael.id, date: amanha, time: "10:30" });
    assert.equal(meio.status, 409);
    assert.match(meio.json.error, /Dra\. Isa já tem horário com Rafael Mendes das 10:00 às 11:00/);
    assert.equal((await recepcao("POST", `${P}/sessoes`, { patientId: rafael.id, date: amanha, time: "11:00" })).status, 201, "colado pode");
    assert.equal((await recepcao("POST", `${P}/sessoes`, { patientId: rafael.id, professionalId: "prof_dan", date: amanha, time: "10:30" })).status, 201, "outro profissional pode");
    assert.equal((await recepcao("POST", `${P}/sessoes`, { patientId: rafael.id, date: "2026-02-31", time: "10:30" })).status, 400);
    const agenda = await recepcao("GET", `/api/admin/appointments?date=${amanha}`);
    assert.ok(agenda.json.appointments.some((a) => a.id === sessao.id), "a sessão aparece na agenda geral");
    assert.equal((await isa("POST", `${P}/sessoes`, { patientId: rafael.id, professionalId: "prof_dan", date: amanha, time: "15:00" })).status, 403, "não marca na agenda alheia");
  });

  await test("Situação da sessão: futuro não se realiza; faltou libera o horário e voltar confere a agenda", async () => {
    assert.equal((await recepcao("PATCH", `${P}/sessoes/${sessao.id}`, { status: "completed" })).json.code, "SESSION_IN_FUTURE");
    assert.equal((await recepcao("PATCH", `${P}/sessoes/${sessao.id}`, { status: "cancelled" })).status, 200);
    const nova = await recepcao("POST", `${P}/sessoes`, { patientId: rafael.id, date: amanha, time: "10:00" });
    assert.equal(nova.status, 201, "o horário cancelado ficou livre");
    assert.equal((await recepcao("PATCH", `${P}/sessoes/${sessao.id}`, { status: "scheduled" })).json.code, "SLOT_CONFLICT");
    const mudou = await recepcao("PATCH", `${P}/sessoes/${nova.json.session.id}`, { time: "14:00" });
    assert.equal(mudou.json.session.time, "14:00");
    assert.equal(mudou.json.session.endTime, "15:00");
    assert.equal((await recepcao("PATCH", `${P}/sessoes/${nova.json.session.id}`, { time: "11:30" })).json.code, "SLOT_CONFLICT");
    assert.equal((await recepcao("PATCH", `${P}/sessoes/${nova.json.session.id}`, { materials: "x" })).status, 403);
  });

  await test("Gerar mês: marca os dias fixos, pula o ocupado com o motivo e repetir não duplica", async () => {
    const [a, m] = hoje.split("-").map(Number);
    const mes = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
    const segundas = [];
    const esperado = [];
    for (let d = `${mes}-01`; d.startsWith(mes); d = addDaysToDateStr(d, 1)) {
      if ([1, 3].includes(getDayOfWeekFromDateStr(d))) esperado.push(d);
      if (getDayOfWeekFromDateStr(d) === 1) segundas.push(d);
    }
    const outro = await dono("POST", `${P}/pacientes`, { name: "Lucas Oliveira", phone: "47997776655", professionalId: "prof_isa", sessionPriceCents: 1000, durationMin: 50 });
    assert.equal((await dono("POST", `${P}/sessoes/gerar`, { patientId: outro.json.patient.id, month: mes })).json.code, "MISSING_SCHEDULE");
    assert.equal((await dono("POST", `${P}/sessoes`, { patientId: outro.json.patient.id, date: segundas[0], time: "07:30" })).status, 201);
    const r = await recepcao("POST", `${P}/sessoes/gerar`, { patientId: rafael.id, month: mes });
    assert.equal(r.status, 201, r.text);
    assert.deepEqual(r.json.created, esperado.filter((d) => d !== segundas[0]));
    assert.equal(r.json.skipped.length, 1);
    assert.match(r.json.skipped[0].reason, /ocupado às 07:30 com Lucas/);
    const de_novo = await recepcao("POST", `${P}/sessoes/gerar`, { patientId: rafael.id, month: mes });
    assert.equal(de_novo.json.created.length, 0);
  });

  let feita;
  await test("Sessão realizada: evolução no prontuário, recebimento pelo caixa, sem cancelar depois", async () => {
    const r = await dono("POST", `${P}/sessoes`, { patientId: rafael.id, date: hoje, time: "06:00" });
    feita = r.json.session;
    assert.equal((await isa("PATCH", `${P}/sessoes/${feita.id}`, { status: "completed", materials: "Blocos lógicos" })).status, 200);
    const nota = await isa("POST", `/api/admin/patients/${rafael.id}/notes`, { appointmentId: feita.id, content: "Fez 4 de 5 tentativas", status: "draft" });
    assert.equal(nota.status, 201, nota.text);
    const ver = async (quem) => (await quem("GET", `${P}/sessoes?from=${hoje}&patientId=${rafael.id}`)).json.sessions.find((s) => s.id === feita.id);
    assert.equal((await ver(isa)).evolucoes[0].draft, true);
    assert.equal((await isa("PATCH", `/api/admin/patients/${rafael.id}/notes/${nota.json.note.id}`, { content: "Fez 5 de 5", status: "finalized" })).status, 200);
    const s = await ver(isa);
    assert.deepEqual([s.evolucoes[0].draft, s.evolucoes[0].text, s.evolucoes[0].author, s.materials], [false, "Fez 5 de 5", "Dra. Isa", "Blocos lógicos"]);
    const daRecepcao = await ver(recepcao);
    assert.equal(daRecepcao.evolucoes, undefined);
    assert.equal(daRecepcao.materials, undefined);
    assert.equal((await dono("PATCH", `${P}/sessoes/${feita.id}`, { status: "cancelled" })).json.code, "HAS_NOTE");
    assert.equal((await recepcao("POST", `/api/admin/fila/${feita.id}/pagamento`, { method: "pix", amountCents: 18000 })).status, 201);
    assert.equal((await ver(recepcao)).paidCents, 18000);
    assert.equal((await dono("PATCH", `${P}/sessoes/${feita.id}`, { status: "cancelled" })).json.code, "HAS_PAYMENT");
    const mes = await dono("GET", `/api/admin/reports/month?month=${hoje.slice(0, 7)}`);
    if (mes.status === 200) assert.equal(mes.json.summary.receivedCents, 18000, "entra no relatório do mês");
  });

  await test("Carteira própria: profissional restrito só vê os seus pacientes e sessões", async () => {
    db.prepare("UPDATE clinics SET professional_scope = 'own' WHERE id = ?").run(CLI);
    try {
      const nomes = (await danton("GET", `${P}/pacientes`)).json.patients.map((p) => p.name);
      assert.ok(nomes.includes("Bia Mendes") && !nomes.includes("Lucas Oliveira"), nomes.join());
      assert.equal((await danton("GET", `${P}/sessoes?from=${hoje}`)).json.sessions.length, 0);
      const dele = await danton("POST", `${P}/pacientes`, { name: "Paciente do Danton", phone: "47990003333" });
      assert.equal(dele.json.patient?.professionalId, "prof_dan", dele.text);
      assert.equal((await danton("POST", `${P}/pacientes`, { name: "Para a Isa", phone: "47990004444", professionalId: "prof_isa" })).status, 403);
      assert.equal((await danton("PATCH", `${P}/sessoes/${feita.id}`, { status: "no_show" })).status, 403);
    } finally {
      db.prepare("UPDATE clinics SET professional_scope = 'clinic' WHERE id = ?").run(CLI);
    }
  });

  await test("Assinatura: cada um envia a sua; só o dono dela e a gestão recebem a imagem", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");
    const U = "/api/admin/timbrado";
    assert.equal((await isa("PUT", `${U}/assinatura/prof_isa`, { dataBase64: png })).status, 200);
    assert.equal((await danton("PUT", `${U}/assinatura/prof_isa`, { dataBase64: png })).status, 403);
    assert.equal((await recepcao("PUT", `${U}/assinatura/prof_isa`, { dataBase64: png })).status, 403);
    assert.equal((await isa("PUT", `${U}/assinatura/prof_isa`, { dataBase64: Buffer.from("<svg/>").toString("base64") })).status, 400);
    const ass = async (quem) => (await quem("GET", U)).json.professionals.find((p) => p.id === "prof_isa").signature;
    assert.ok((await ass(isa)).startsWith("data:image/png;base64,"));
    assert.ok(await ass(dono));
    assert.equal(await ass(danton), "");
    assert.equal(await ass(recepcao), "");
    assert.equal((await enfermagem("GET", U)).status, 200, "todos usam o timbre nos PDFs");
    assert.equal((await outra("DELETE", `${U}/assinatura/prof_isa`)).status, 200);
    assert.ok(await ass(isa), "outra clínica não apaga");
  });

  await test("Anexos: Word de verdade entra e baixa; zip disfarçado é barrado", async () => {
    const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const enviar = (bytes, mime, name) => isa("POST", "/api/admin/anexos", { patientId: rafael.id, file: { name, mime, dataBase64: Buffer.from(bytes, "latin1").toString("base64") } });
    const ok = await enviar("PK\x03\x04....word/document.xml....", docx, "relatório.docx");
    assert.equal(ok.status, 201, ok.text);
    const arq = await isa("GET", `/api/admin/anexos/${ok.json.anexo.id}/arquivo`);
    assert.match(arq.headers.get("content-disposition"), /^attachment/);
    assert.equal((await enviar("PK\x03\x04....virus.exe....", docx, "x.docx")).status, 400);
    assert.equal((await enviar("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1....", "application/msword", "antigo.doc")).status, 201);
  });

  await test("Importar do navegador: entra uma vez só, avisa o que não coube e guarda a evolução", async () => {
    const corpo = {
      patients: [
        { oldId: "pat1", name: "Newton Costa", cpf: "456.789.012-33", phone: "(47) 99666-7788", birthDate: "2016-08-19", responsible: "Patrícia Costa (Mãe)", sessionPriceCents: 21000, weeklyDays: [2, 4], defaultTime: "10:00", professionalId: "prof_dan", materialsPlan: "Leitura", anamnese: { queixa: "Concentração" } },
        { oldId: "pat9", name: "Rafael Mendes", cpf: "529.982.247-25", phone: "", professionalId: "prof_isa", weeklyDays: [], anamnese: {} },
      ],
      appointments: [
        { oldId: "a1", patientOldId: "pat1", professionalId: "prof_dan", date: addDaysToDateStr(hoje, -3), time: "10:00", priceCents: 21000, status: "compareceu", evolution: "Focou 25 minutos" },
        { oldId: "a2", patientOldId: "pat1", professionalId: "prof_dan", date: amanha, time: "10:30", priceCents: 21000, status: "agendado", evolution: "" },
      ],
    };
    assert.equal((await recepcao("POST", `${P}/importar`, corpo)).status, 403);
    const antes = db.prepare("SELECT COUNT(*) AS n FROM patients WHERE clinic_id = ?").get(CLI).n;
    const r = await dono("POST", `${P}/importar`, corpo);
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.sessions, 1);
    assert.equal(r.json.patients.find((p) => p.oldId === "pat9").patientId, rafael.id, "mesmo CPF: usa o cadastro que já existe");
    assert.equal(r.json.warnings.length, 3, r.json.warnings.join(" | "));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM patients WHERE clinic_id = ?").get(CLI).n, antes + 1);
    const newton = r.json.patients.find((p) => p.oldId === "pat1").patientId;
    const s = (await dono("GET", `${P}/sessoes?from=${addDaysToDateStr(hoje, -3)}&to=${hoje}&patientId=${newton}`)).json.sessions[0];
    assert.deepEqual([s.status, s.priceCents, s.evolucoes[0].text], ["completed", 21000, "Focou 25 minutos"]);
    assert.equal(db.prepare("SELECT last_visit_at FROM patients WHERE id = ?").get(newton).last_visit_at.slice(0, 10), addDaysToDateStr(hoje, -3));
    assert.equal(db.prepare("SELECT encounter_at FROM clinical_notes WHERE id = ?").get(s.evolucoes[0].id).encounter_at.slice(0, 10), addDaysToDateStr(hoje, -3), "vale a data da sessão, não a da importação");
    assert.match(s.evolucoes[0].author, /importação/, "não atribui a autoria ao profissional");
    const de_novo = await dono("POST", `${P}/importar`, corpo);
    assert.equal(de_novo.json.sessions, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM patients WHERE clinic_id = ?").get(CLI).n, antes + 1);
    const depois = (await dono("GET", `${P}/pacientes`)).json.patients.find((p) => p.id === rafael.id);
    assert.equal(depois.sessionPriceCents, 18000, "importar não passa por cima da ficha que já existia");
    assert.equal(depois.anamnese.queixa, ANAMNESE.queixa);
  });

  await test("LGPD: a cópia dos dados traz a ficha particular; paciente com anamnese é arquivado, não apagado", async () => {
    const e = await dono("GET", `/api/admin/patients/${rafael.id}/export`);
    assert.ok(e.json.consultas.length > 0 && e.json.prontuario.length > 0 && e.json.pagamentos.length > 0);
    assert.match(e.json.ficha_particular[0].anamnese_json, /Dificuldade de fala/);
    const novo = await dono("POST", `${P}/pacientes`, { name: "Só Anamnese", phone: "47990001111", anamnese: { queixa: "Sono" } });
    assert.equal((await dono("DELETE", `/api/admin/patients/${novo.json.patient.id}`)).json.archived, true);
    const vazio = await dono("POST", `${P}/pacientes`, { name: "Sem Nada", phone: "47990002222", anamnese: {} });
    assert.equal((await dono("DELETE", `/api/admin/patients/${vazio.json.patient.id}`)).json.archived, false);
    assert.ok(!(await dono("GET", `${P}/pacientes`)).json.patients.some((p) => p.name === "Só Anamnese"), "arquivado some da lista");
  });

  await test("Tirar da lista mantém o cadastro e dá para voltar", async () => {
    assert.equal((await isa("DELETE", `${P}/pacientes/${rafael.id}`)).status, 403);
    assert.equal((await recepcao("DELETE", `${P}/pacientes/${rafael.id}`)).status, 200);
    assert.ok(!(await dono("GET", `${P}/pacientes`)).json.patients.some((p) => p.id === rafael.id));
    const volta = await dono("POST", `${P}/pacientes`, { patientId: rafael.id });
    assert.equal(volta.status, 201, volta.text);
    assert.equal(volta.json.patient.anamnese.queixa, ANAMNESE.queixa);
    assert.equal((await dono("POST", `${P}/pacientes`, { patientId: rafael.id })).json.code, "ALREADY_EXISTS");
  });
} finally {
  server.close();
  server.closeAllConnections?.();
  db.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows solta o arquivo depois */ }
}
console.log(`\nParticulares: ${passou} passou, ${falhou} falhou.`);
process.exit(falhou ? 1 : 0);
