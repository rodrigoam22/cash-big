import React, { useState, useEffect, useMemo, useCallback } from "react";
import { supabase } from "./supabase";
import { buscarCotacao, lerCache } from "./cotacao";
import { COMPETICOES } from "./ligas";
import { Check, Trophy, ChevronLeft, ChevronRight } from "lucide-react";

const fmtBRL = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmtUSD = (v) => (Number(v) || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });

// chave de agrupamento: sem acento, minúsculo, espaços únicos
const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();


// Base de conhecimento: liga nacional de cada clube (a liga real é sempre por jogo, editável)
const BASE = {
  "Premier League": { reg: "eu", t: "Arsenal|Aston Villa|Bournemouth|Brentford|Brighton|Chelsea|Crystal Palace|Everton|Fulham|Liverpool|Manchester City|Man City|Manchester United|Man United|Newcastle|Newcastle United|Nottingham Forest|Tottenham|Spurs|West Ham|Wolves|Wolverhampton|Leeds|Leeds United|Burnley|Sunderland|Leicester|Southampton|Ipswich" },
  "La Liga": { reg: "eu", t: "Real Madrid|Barcelona|Atletico Madrid|Atletico de Madrid|Sevilla|Real Betis|Betis|Real Sociedad|Villarreal|Athletic Bilbao|Athletic Club|Valencia|Girona|Osasuna|Celta|Celta Vigo|Getafe|Mallorca|Rayo Vallecano|Alaves|Las Palmas|Espanyol|Elche|Levante|Real Oviedo" },
  "Serie A": { reg: "eu", t: "Inter|Inter Milan|Internazionale|Milan|AC Milan|Juventus|Napoli|Roma|Lazio|Atalanta|Fiorentina|Bologna|Torino|Udinese|Genoa|Cagliari|Lecce|Verona|Hellas Verona|Parma|Como|Sassuolo|Cremonese|Pisa" },
  "Bundesliga": { reg: "eu", t: "Bayern|Bayern Munich|Bayern de Munique|Borussia Dortmund|Dortmund|Leverkusen|Bayer Leverkusen|RB Leipzig|Leipzig|Eintracht Frankfurt|Frankfurt|Stuttgart|Wolfsburg|Freiburg|Hoffenheim|Mainz|Augsburg|Union Berlin|Werder Bremen|Bremen|Monchengladbach|Borussia Monchengladbach|Heidenheim|St Pauli|Koln|Hamburg|Hamburgo" },
  "Ligue 1": { reg: "eu", t: "PSG|Paris Saint Germain|Paris SG|Marseille|Lyon|Monaco|Lille|Nice|Rennes|Lens|Strasbourg|Nantes|Toulouse|Brest|Reims|Montpellier|Auxerre|Angers|Le Havre|Metz" },
  "Primeira Liga": { reg: "eu", t: "Benfica|Porto|Sporting|Sporting CP|Braga|Vitoria Guimaraes|Guimaraes|Famalicao|Casa Pia|Estoril|Moreirense|Arouca|Gil Vicente" },
  "Eredivisie": { reg: "eu", t: "Ajax|PSV|Feyenoord|AZ|AZ Alkmaar|Twente|Utrecht" },
  "Süper Lig": { reg: "eu", t: "Galatasaray|Fenerbahce|Besiktas|Trabzonspor" },
  "Scottish Premiership": { reg: "eu", t: "Celtic|Rangers" },
  "Pro League (Bélgica)": { reg: "eu", t: "Club Brugge|Brugge|Anderlecht|Union Saint Gilloise|Genk|Gent" },
  "Super League (Grécia)": { reg: "eu", t: "Olympiacos|Panathinaikos|AEK Athens|AEK|PAOK" },
  "Brasileirão Série A": { reg: "sa", t: "Flamengo|Palmeiras|Corinthians|Sao Paulo|Santos|Fluminense|Botafogo|Vasco|Vasco da Gama|Gremio|Internacional|Atletico Mineiro|Atletico MG|Cruzeiro|Bahia|Fortaleza|Athletico Paranaense|Athletico PR|Bragantino|Red Bull Bragantino|Vitoria|Juventude|Sport|Ceara|Mirassol|Coritiba|Chapecoense|Remo" },
  "Liga Profesional (Argentina)": { reg: "sa", t: "Boca Juniors|Boca|River Plate|River|Racing|Independiente|San Lorenzo|Estudiantes|Velez|Talleres|Lanus|Argentinos Juniors|Rosario Central" },
};
const CLUBE_LIGA = {};
Object.entries(BASE).forEach(([liga, { reg, t }]) => t.split("|").forEach((n) => { CLUBE_LIGA[norm(n)] = { liga, reg }; }));

// tenta achar "Time A x Time B" na descrição
const lerTimes = (desc) => {
  if (!desc) return null;
  const d = String(desc).replace(/\([^)]*\)/g, "").replace(/\[[^\]]*\]/g, "").split(/\s*[|·;]\s*/)[0].trim();
  const p = d.split(/\s+(?:x|vs\.?|v|×)\s+|\s+-\s+/i);
  if (p.length !== 2) return null;
  const a = p[0].trim(), b = p[1].trim();
  if (!a || !b || a.length > 35 || b.length > 35) return null;
  return [a, b];
};

const timesDaOp = (o) => {
  if (o.evento_home || o.evento_away) return [o.evento_home, o.evento_away].filter(Boolean);
  return lerTimes(o.descricao) || [];
};

const cardBox = { background: "#151833", border: "1px solid #2a2f52", borderRadius: 12, padding: 16 };
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const pad2 = (n) => String(n).padStart(2, "0");
const diaSemana = (dataStr) => { const [y, m, d] = String(dataStr).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d).getDay(); };

export default function Ranking() {
  const hoje = new Date();
  const [ops, setOps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [aba, setAba] = useState("jogos"); // jogos | times | ligas | dias | ajustar
  const [geral, setGeral] = useState(false);
  const [ano, setAno] = useState(hoje.getFullYear());
  const [mes, setMes] = useState(hoje.getMonth());
  const [ordem, setOrdem] = useState("melhores"); // melhores | piores | roi
  const [comBonus, setComBonus] = useState(false);
  const [soSemLiga, setSoSemLiga] = useState(true);
  const [edits, setEdits] = useState({});
  const [salvandoId, setSalvandoId] = useState(null);
  const [rate, setRate] = useState(null);

  useEffect(() => {
    const atualizar = async (forcar) => {
      if (!forcar) { const c = lerCache(); if (c) { setRate(c); return; } }
      try { setRate(await buscarCotacao()); } catch (e) { console.error("Erro ao buscar cotação", e); }
    };
    atualizar(false);
    const t = setInterval(() => atualizar(true), 5 * 60 * 1000);
    return () => clearInterval(t);
  }, []);
  const usdToBrl = rate?.value || 5;
  const usdFmt = (brl) => { const v = (Number(brl) || 0) / usdToBrl; return `${v >= 0 ? "+" : "-"}${fmtUSD(Math.abs(v))}`; };
  const brlFmt = (brl) => { const v = Number(brl) || 0; return `${v < 0 ? "-" : ""}${fmtBRL(Math.abs(v))}`; };

  const carregar = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("operacoes")
      .select("id,data,descricao,tipo,apostado,lucro,status,fora_media,evento_home,evento_away,evento_liga")
      .eq("status", "finalizado")
      .order("data", { ascending: false });
    setOps(data || []);
    setLoading(false);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const mudarMes = (d) => { let m = mes + d, a = ano; if (m < 0) { m = 11; a -= 1; } if (m > 11) { m = 0; a += 1; } setMes(m); setAno(a); };
  const prefixoMes = `${ano}-${pad2(mes + 1)}`;
  const noPeriodo = useCallback((o) => (geral || String(o.data).startsWith(prefixoMes)) && (comBonus || !o.fora_media), [geral, prefixoMes, comBonus]);
  const periodoTxt = geral ? "geral" : MESES[mes];

  // nome mais usado de cada chave (pra exibir bonito)
  const nomes = useMemo(() => {
    const cont = {};
    ops.forEach((o) => timesDaOp(o).forEach((t) => { const k = norm(t); cont[k] = cont[k] || {}; cont[k][t.trim()] = (cont[k][t.trim()] || 0) + 1; }));
    const out = {};
    Object.keys(cont).forEach((k) => { out[k] = Object.entries(cont[k]).sort((a, b) => b[1] - a[1])[0][0]; });
    return out;
  }, [ops]);

  const ligaDoTime = useMemo(() => {
    const cont = {};
    ops.forEach((o) => {
      if (!o.evento_liga) return;
      timesDaOp(o).forEach((t) => { const k = norm(t); cont[k] = cont[k] || {}; cont[k][o.evento_liga] = (cont[k][o.evento_liga] || 0) + 1; });
    });
    const out = {};
    Object.keys(cont).forEach((k) => { out[k] = Object.entries(cont[k]).sort((a, b) => b[1] - a[1])[0][0]; });
    return out;
  }, [ops]);

  const ligaDoConfronto = useMemo(() => {
    const out = {};
    ops.forEach((o) => {
      if (!o.evento_liga) return;
      const t = timesDaOp(o).map(norm).sort().join("|");
      if (t.includes("|")) out[t] = out[t] || o.evento_liga;
    });
    return out;
  }, [ops]);

  const sugerirLiga = useCallback((o) => {
    const ts = timesDaOp(o);
    if (ts.length === 2) {
      const aprendida = ligaDoConfronto[ts.map(norm).sort().join("|")];
      if (aprendida) return aprendida;
      const A = CLUBE_LIGA[norm(ts[0])], B = CLUBE_LIGA[norm(ts[1])];
      if (A && B) {
        if (A.liga === B.liga) return A.liga;
        if (A.reg === B.reg) return A.reg === "eu" ? "Champions League" : "Libertadores"; // ligas diferentes = copa continental (ajuste p/ Europa/Conference)
        return "";
      }
      if (A || B) return (A || B).liga;
    }
    for (const t of ts) { const l = ligaDoTime[norm(t)]; if (l) return l; }
    return "";
  }, [ligaDoTime, ligaDoConfronto]);

  const ordenar = (lista) => lista.sort((a, b) => (ordem === "piores" ? a.lucro - b.lucro : ordem === "roi" ? b.roi - a.roi : b.lucro - a.lucro));

  const agrupar = (chaveFn) => {
    const mapa = {};
    ops.filter(noPeriodo).forEach((o) => {
      chaveFn(o).forEach(({ k, nome }) => {
        const m = (mapa[k] = mapa[k] || { nome, jogos: 0, lucro: 0, apostado: 0 });
        m.jogos += 1; m.lucro += Number(o.lucro || 0); m.apostado += Number(o.apostado || 0);
      });
    });
    return ordenar(Object.values(mapa).map((m) => ({ ...m, roi: m.apostado > 0 ? (m.lucro / m.apostado) * 100 : 0 })));
  };

  const rankTimes = useMemo(() => agrupar((o) => timesDaOp(o).map((t) => ({ k: norm(t), nome: nomes[norm(t)] || t }))), [ops, geral, ano, mes, ordem, comBonus, nomes]); // eslint-disable-line
  const rankLigas = useMemo(() => agrupar((o) => (o.evento_liga ? [{ k: norm(o.evento_liga), nome: o.evento_liga.trim() }] : [])), [ops, geral, ano, mes, ordem, comBonus]); // eslint-disable-line
  const rankJogos = useMemo(() => ordenar(ops.filter(noPeriodo).map((o) => ({
    nome: o.descricao || "(sem descrição)", jogos: 1, lucro: Number(o.lucro || 0), apostado: Number(o.apostado || 0),
    roi: Number(o.apostado) > 0 ? (Number(o.lucro || 0) / Number(o.apostado)) * 100 : 0, data: o.data, liga: o.evento_liga,
  }))), [ops, geral, ano, mes, ordem, comBonus]); // eslint-disable-line

  const porDia = useMemo(() => {
    const d = DIAS.map((nome, i) => ({ nome, i, jogos: 0, lucro: 0, apostado: 0, datas: new Set() }));
    ops.filter(noPeriodo).forEach((o) => {
      const x = d[diaSemana(o.data)];
      x.jogos += 1; x.lucro += Number(o.lucro || 0); x.apostado += Number(o.apostado || 0); x.datas.add(String(o.data).slice(0, 10));
    });
    return d.map((x) => ({ ...x, diasAtivos: x.datas.size, mediaDia: x.datas.size ? x.lucro / x.datas.size : 0, mediaJogo: x.jogos ? x.lucro / x.jogos : 0 }));
  }, [ops, geral, ano, mes, comBonus]); // eslint-disable-line

  const semLiga = ops.filter((o) => !o.evento_liga && !o.fora_media).length;
  const sugestoes = ops.filter((o) => !o.evento_liga && sugerirLiga(o));
  const todosTimes = Object.values(nomes).sort();
  const todasLigas = [...new Set([...COMPETICOES, ...ops.map((o) => (o.evento_liga || "").trim()).filter(Boolean)])].sort();

  const valorEdit = (o) => {
    const e = edits[o.id];
    const t = timesDaOp(o);
    return {
      home: e?.home ?? (o.evento_home || t[0] || ""),
      away: e?.away ?? (o.evento_away || t[1] || ""),
      liga: e?.liga ?? (o.evento_liga || sugerirLiga(o)),
    };
  };
  const setEdit = (o, campo, valor) => setEdits((p) => ({ ...p, [o.id]: { ...valorEdit(o), ...(p[o.id] || {}), [campo]: valor } }));

  const salvarOp = async (o, v) => {
    setSalvandoId(o.id);
    const patch = { evento_home: v.home.trim() || null, evento_away: v.away.trim() || null, evento_liga: v.liga.trim() || null };
    const { error } = await supabase.from("operacoes").update(patch).eq("id", o.id);
    setSalvandoId(null);
    if (error) { alert("Erro ao salvar: " + error.message); return; }
    setOps((prev) => prev.map((x) => (x.id === o.id ? { ...x, ...patch } : x)));
    setEdits((p) => { const n = { ...p }; delete n[o.id]; return n; });
  };

  const aplicarSugestoes = async () => {
    setSalvandoId("todas");
    await Promise.all(sugestoes.map((o) => {
      const t = timesDaOp(o);
      return supabase.from("operacoes").update({ evento_liga: sugerirLiga(o), evento_home: o.evento_home || t[0] || null, evento_away: o.evento_away || t[1] || null }).eq("id", o.id);
    }));
    setSalvandoId(null);
    carregar();
  };

  const botao = (ativo) => ({ padding: "7px 13px", borderRadius: 8, fontSize: 12.5, fontWeight: 600, border: `1px solid ${ativo ? "#00e676" : "#2a2f52"}`, background: ativo ? "rgba(0,230,118,.12)" : "transparent", color: ativo ? "#00e676" : "#8b90b3" });
  const cor = (v) => (v >= 0 ? "#00e676" : "#ff5a6a");
  const MEDALHA = ["#f5c518", "#c0c6d8", "#e8955a"];

  // linha de ranking no estilo cartão: posição, nome, detalhes e lucro em US$ / R$
  const linhaRank = (m, i) => (
    <div key={m.nome + i + (m.data || "")} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 12px", border: "1px solid #23274a", borderRadius: 12, background: "rgba(255,255,255,.02)" }}>
      <div style={{ width: 34, height: 34, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 13, background: i < 3 && ordem !== "piores" ? MEDALHA[i] : "#262a4d", color: i < 3 && ordem !== "piores" ? "#1a1a1a" : "#b4b9d6" }}>{i + 1}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 800, color: "#fafafa", fontSize: 14, textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.nome}</div>
        <div className="mono" style={{ fontSize: 11, color: "#8b90b3" }}>
          {m.data ? `${String(m.data).slice(8, 10)}/${String(m.data).slice(5, 7)} · ` : ""}{m.jogos} jogo{m.jogos > 1 ? "s" : ""} · apostado {fmtUSD(m.apostado / usdToBrl)}{m.liga ? ` · ${m.liga}` : ""}
        </div>
      </div>
      <div style={{ textAlign: "right", flexShrink: 0 }}>
        <div className="mono" style={{ fontSize: 15, fontWeight: 800, color: cor(m.lucro) }}>{usdFmt(m.lucro)}</div>
        <div className="mono" style={{ fontSize: 11, color: "#8b90b3" }}>{brlFmt(m.lucro)} · {m.roi.toFixed(1)}%</div>
      </div>
    </div>
  );

  const lista = (itens, vazio) => (itens.length === 0 ? <div style={{ color: "#6b7099", fontSize: 13, padding: "18px 4px" }}>{vazio}</div> : <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{itens.map(linhaRank)}</div>);

  const maxAbsDia = Math.max(1, ...porDia.map((d) => Math.abs(d.lucro)));
  const diasComJogo = porDia.filter((d) => d.jogos > 0);
  const melhorDia = diasComJogo.length ? diasComJogo.reduce((a, b) => (b.lucro > a.lucro ? b : a)) : null;
  const piorDia = diasComJogo.length ? diasComJogo.reduce((a, b) => (b.lucro < a.lucro ? b : a)) : null;

  const listaAjuste = ops.filter((o) => (!soSemLiga || !o.evento_liga) && !(soSemLiga && o.fora_media)).slice(0, 150);
  const tituloAba = { jogos: "Ranking de jogos", times: "Ranking de times", ligas: "Ranking de ligas", dias: "Lucro por dia da semana", ajustar: "Ajustar jogos" }[aba];
  const totalPeriodo = ops.filter(noPeriodo).length;

  return (
    <div>
      <datalist id="dl-times">{todosTimes.map((t) => <option key={t} value={t} />)}</datalist>
      <datalist id="dl-ligas">{todasLigas.map((t) => <option key={t} value={t} />)}</datalist>

      <div style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Trophy size={22} color="#f5c518" />
          <div style={{ fontSize: 20, fontWeight: 800, color: "#fafafa" }}>{tituloAba}{aba !== "ajustar" ? ` · ${periodoTxt}` : ""}</div>
        </div>
        {aba !== "ajustar" && <div style={{ fontSize: 12.5, color: "#8b90b3", marginTop: 4 }}>{totalPeriodo} jogos finalizados · {ordem === "piores" ? "da maior perda ao menor lucro" : ordem === "roi" ? "do maior ao menor ROI" : "do maior lucro à maior perda"}</div>}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {[["jogos", "Jogos"], ["times", "Times"], ["ligas", "Ligas"], ["dias", "Dias da semana"], ["ajustar", `Ajustar${semLiga ? ` (${semLiga} sem liga)` : ""}`]].map(([v, l]) => <button key={v} onClick={() => setAba(v)} style={botao(aba === v)}>{l}</button>)}
      </div>

      {aba !== "ajustar" && (
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button onClick={() => { setGeral(false); mudarMes(-1); }} style={{ ...botao(false), padding: "6px 8px" }}><ChevronLeft size={14} /></button>
            <button onClick={() => setGeral(false)} style={{ ...botao(!geral), textTransform: "capitalize", minWidth: 128 }}>{MESES[mes]} {ano}</button>
            <button onClick={() => { setGeral(false); mudarMes(1); }} style={{ ...botao(false), padding: "6px 8px" }}><ChevronRight size={14} /></button>
            <button onClick={() => setGeral(true)} style={botao(geral)}>Geral</button>
          </div>
          {aba !== "dias" && (
            <div style={{ display: "flex", gap: 6 }}>
              {[["melhores", "Melhores"], ["piores", "Piores"], ["roi", "ROI"]].map(([v, l]) => <button key={v} onClick={() => setOrdem(v)} style={botao(ordem === v)}>{l}</button>)}
            </div>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#8b90b3", cursor: "pointer" }}>
            <input type="checkbox" checked={comBonus} onChange={(e) => setComBonus(e.target.checked)} />
            incluir bônus/cashback (fora da média)
          </label>
        </div>
      )}

      {loading ? (
        <div style={{ color: "#6b7099", fontSize: 13 }}>Carregando…</div>
      ) : aba === "jogos" ? (
        lista(rankJogos, "Nenhum jogo finalizado neste período.")
      ) : aba === "times" ? (
        <>
          {lista(rankTimes, "Nenhum time encontrado neste período. O sistema lê nomes no formato \"Time A x Time B\" na descrição; use \"Ajustar\" para corrigir os demais.")}
          <div style={{ fontSize: 10.5, color: "#6b7099", marginTop: 10 }}>O lucro de cada jogo conta para os dois times envolvidos.</div>
        </>
      ) : aba === "ligas" ? (
        lista(rankLigas, "Nenhuma liga definida neste período. Vá em \"Ajustar\" e preencha a liga das operações.")
      ) : aba === "dias" ? (
        <div style={cardBox}>
          {melhorDia && (
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginBottom: 14, fontSize: 12.5, color: "#b4b9d6" }}>
              <span>Melhor dia: <b style={{ color: "#00e676" }}>{melhorDia.nome}</b> ({usdFmt(melhorDia.lucro)})</span>
              <span>Pior dia: <b style={{ color: "#ff5a6a" }}>{piorDia.nome}</b> ({usdFmt(piorDia.lucro)})</span>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {porDia.map((d) => (
              <div key={d.nome}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 4 }}>
                  <span style={{ fontWeight: 700, color: "#fafafa", fontSize: 13.5 }}>{d.nome}</span>
                  <span className="mono" style={{ fontSize: 13.5, fontWeight: 800, color: d.jogos ? cor(d.lucro) : "#6b7099" }}>{d.jogos ? usdFmt(d.lucro) : "—"}</span>
                </div>
                <div style={{ height: 8, borderRadius: 4, background: "#1d2145", overflow: "hidden" }}>
                  <div style={{ width: `${(Math.abs(d.lucro) / maxAbsDia) * 100}%`, height: "100%", background: d.lucro >= 0 ? "#00e676" : "#ff5a6a" }} />
                </div>
                <div className="mono" style={{ fontSize: 10.5, color: "#8b90b3", marginTop: 3 }}>
                  {d.jogos} jogo{d.jogos === 1 ? "" : "s"} · {d.diasAtivos} dia{d.diasAtivos === 1 ? "" : "s"} · média/dia {d.diasAtivos ? usdFmt(d.mediaDia) : "—"} · média/jogo {d.jogos ? usdFmt(d.mediaJogo) : "—"}
                </div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 10.5, color: "#6b7099", marginTop: 12 }}>Dia da semana pela data da operação. "Média/dia" divide o lucro pelo número de datas diferentes em que houve jogo naquele dia da semana.</div>
        </div>
      ) : (
        <div style={cardBox}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
            <button onClick={() => setSoSemLiga(true)} style={botao(soSemLiga)}>Só sem liga</button>
            <button onClick={() => setSoSemLiga(false)} style={botao(!soSemLiga)}>Todos</button>
            <div style={{ flex: 1 }} />
            {sugestoes.length > 0 && (
              <button onClick={aplicarSugestoes} disabled={salvandoId === "todas"} style={{ ...botao(true), padding: "7px 12px" }}>
                {salvandoId === "todas" ? "aplicando…" : `Aplicar ${sugestoes.length} liga${sugestoes.length > 1 ? "s" : ""} sugerida${sugestoes.length > 1 ? "s" : ""}`}
              </button>
            )}
          </div>
          <div style={{ fontSize: 11, color: "#6b7099", marginBottom: 10 }}>
            A liga vale por jogo, então o mesmo clube pode aparecer na liga nacional, na Champions, na Europa League etc. A liga sugerida vem de uma base de clubes conhecidos (dois clubes de ligas diferentes sugerem Champions League ou Libertadores; troque se for Europa/Conference) e do que você já preencheu antes.
          </div>
          {listaAjuste.length === 0 && <div style={{ color: "#6b7099", fontSize: 13 }}>Nada pendente. 🎉</div>}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {listaAjuste.map((o) => {
              const v = valorEdit(o);
              const mudou = v.home !== (o.evento_home || timesDaOp(o)[0] || "") || v.away !== (o.evento_away || timesDaOp(o)[1] || "") || v.liga !== (o.evento_liga || "");
              return (
                <div key={o.id} style={{ border: "1px solid #23274a", borderRadius: 8, padding: 10, background: "rgba(255,255,255,.015)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, marginBottom: 8 }}>
                    <span style={{ color: "#b4b9d6" }}><span className="mono" style={{ color: "#6b7099" }}>{String(o.data).slice(5, 10).split("-").reverse().join("/")}</span> · {o.descricao || "(sem descrição)"}</span>
                    <span className="mono" style={{ color: cor(o.lucro), fontWeight: 700, whiteSpace: "nowrap" }}>{usdFmt(o.lucro)}</span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 8 }}>
                    <input list="dl-times" value={v.home} onChange={(e) => setEdit(o, "home", e.target.value)} placeholder="Time 1" className="input-field" />
                    <input list="dl-times" value={v.away} onChange={(e) => setEdit(o, "away", e.target.value)} placeholder="Time 2" className="input-field" />
                    <input list="dl-ligas" value={v.liga} onChange={(e) => setEdit(o, "liga", e.target.value)} placeholder="Liga" className="input-field" />
                    <button onClick={() => salvarOp(o, v)} disabled={salvandoId === o.id || (!mudou && !!o.evento_liga)} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 8, border: "none", fontWeight: 700, fontSize: 12.5, background: mudou || !o.evento_liga ? "#00e676" : "#2a2f52", color: mudou || !o.evento_liga ? "#0b0e1d" : "#6b7099" }}>
                      <Check size={13} /> {salvandoId === o.id ? "salvando…" : "Salvar"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {ops.filter((o) => !soSemLiga || !o.evento_liga).length > 150 && <div style={{ fontSize: 11, color: "#6b7099", marginTop: 10 }}>Mostrando os 150 mais recentes; salve alguns para ver os próximos.</div>}
        </div>
      )}
    </div>
  );
}
