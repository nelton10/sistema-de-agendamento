/* Datas como a clínica usa: sempre o dia de Brasília, no formato AAAA-MM-DD. */

export const hojeBr = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

export function somarDias(data: string, n: number) {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function ultimoDia(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  return `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

/** Instante gravado em UTC → dia de Brasília (25/12/2026). */
export const diaDoInstante = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");

export function mesPorExtenso(mes: string) {
  const t = new Date(`${mes}-15T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  return t[0].toUpperCase() + t.slice(1);
}

export function diaPorExtenso(data: string) {
  const t = new Date(`${data}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return t[0].toUpperCase() + t.slice(1);
}
