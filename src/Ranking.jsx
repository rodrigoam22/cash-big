import React, { useState, useEffect, useMemo, useCallback } from "react";
import { supabase } from "./supabase";
import { buscarCotacao, lerCache } from "./cotacao";
import { COMPETICOES } from "./ligas";
import { Check, Trophy } from "lucide-react";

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

export default function Ranking() {
  const [ops, setOps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [aba, setAba] = useState("times"); // times | ligas | ajustar
  const [periodo, setPeriodo] = useState("total"); // total | ano | mes
  const [ordem, setOrdem] = useState("lucro"); // lucro | pior | roi | jogos
  const [soSemLiga, setSoSemLiga] = useState(true);
  const [edits, setEdits] = useState({});
  const [salvandoId, setSalvandoId] = useState(null);
  const [rate, setRate] = useState(null);
  const [moeda, setMoeda] = useState("USD");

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
  const fmt = (v) => (moeda === "USD" ? fmtUSD((Number(v) || 0) / usdToBrl) : fmtBRL(v));

  const carregar = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("operacoes")
      .select("id,data,descricao,tipo,apostado,lucro,status,evento_home,evento_away,evento_liga")
      .eq("status", "finalizado")
      .order("data", { ascending: false });
    setOps(data || []);
    setLoading(false);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const hoje = new Date();
  const anoStr = String(hoje.getFullYear());
  const mesStr = `${anoStr}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
  const noPeriodo = useCallback((o) => (periodo === "total" ? true : periodo === "ano" ? String(o.data).startsWith(anoStr) : String(o.data).startsWith(mesStr)), [periodo, anoStr, mesStr]);

  // nome mais usado de cada chave (pra exibir bonito)
  const nomes = useMemo(() => {
    const cont = {};
    ops.forEach((o) => timesDaOp(o).forEach((t) => { const k = norm(t); cont[k] = cont[k] || {}; cont[k][t.trim()] = (cont[k][t.trim()] || 0) + 1; }));
    const out = {};
    Object.keys(cont).forEach((k) => { out[k] = Object.entries(cont[k]).sort((a, b) => b[1] - a[1])[0][0]; });
    return out;
  }, [ops]);

  // liga mais comum de cada time (pra sugerir)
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

  // liga já usada neste mesmo confronto (aprendizado)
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

  const agrupar = (chaveFn) => {
    const mapa = {};
    ops.filter(noPeriodo).forEach((o) => {
      chaveFn(o).forEach(({ k, nome }) => {
        const m = (mapa[k] = mapa[k] || { nome, jogos: 0, lucro: 0, apostado: 0, vitorias: 0 });
        m.jogos += 1; m.lucro += Number(o.lucro || 0); m.apostado += Number(o.apostado || 0);
        if (Number(o.lucro || 0) > 0) m.vitorias += 1;
      });
    });
    const lista = Object.values(mapa).map((m) => ({ ...m, roi: m.apostado > 0 ? (m.lucro / m.apostado) * 100 : 0 }));
    lista.sort((a, b) => (ordem === "pior" ? a.lucro - b.lucro : ordem === "roi" ? b.roi - a.roi : ordem === "jogos" ? b.jogos - a.jogos : b.lucro - a.lucro));
    return lista;
  };

  const rankTimes = useMemo(() => agrupar((o) => timesDaOp(o).map((t) => ({ k: norm(t), nome: nomes[norm(t)] || t }))), [ops, periodo, ordem, nomes]); // eslint-disable-line
  const rankLigas = useMemo(() => agrupar((o) => (o.evento_liga ? [{ k: norm(o.evento_liga), nome: o.evento_liga.trim() }] : [])), [ops, periodo, ordem]); // eslint-disable-line

  const semLiga = ops.filter((o) => !o.evento_liga).length;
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

  const botao = (ativo) => ({ padding: "6px 12px", borderRadius: 7, fontSize: 12, fontWeight: 600, border: `1px solid ${ativo ? "#00e676" : "#2a2f52"}`, background: ativo ? "rgba(0,230,118,.12)" : "transparent", color: ativo ? "#00e676" : "#8b90b3" });
  const cor = (v) => (v >= 0 ? "#00e676" : "#ff5a6a");

  const tabela = (lista, rotulo) => (
    lista.length === 0 ? (
      <div style={{ color: "#6b7099", fontSize: 13, padding: "18px 4px" }}>
        {aba === "ligas" ? "Nenhuma liga definida ainda. Vá em \"Ajustar jogos\" e preencha a liga das operações." : "Nenhum time encontrado. O sistema lê nomes no formato \"Time A x Time B\" na descrição; use \"Ajustar jogos\" para corrigir os demais."}
      </div>
    ) : (
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ color: "#8b90b3", fontSize: 10.5, textTransform: "uppercase", letterSpacing: 0.5, textAlign: "right" }}>
              <th style={{ textAlign: "left", padding: "6px 8px" }}>#</th>
              <th style={{ textAlign: "left", padding: "6px 8px" }}>{rotulo}</th>
              <th style={{ padding: "6px 8px" }}>Jogos</th>
              <th style={{ padding: "6px 8px" }}>Vitórias</th>
              <th style={{ padding: "6px 8px" }}>Apostado</th>
              <th style={{ padding: "6px 8px" }}>ROI</th>
              <th style={{ padding: "6px 8px" }}>Lucro</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((m, i) => (
              <tr key={m.nome + i} style={{ borderTop: "1px solid #23274a" }}>
                <td className="mono" style={{ padding: "8px", color: "#6b7099" }}>{i + 1}</td>
                <td style={{ padding: "8px", color: "#fafafa", fontWeight: 600 }}>{m.nome}</td>
                <td className="mono" style={{ padding: "8px", textAlign: "right", color: "#b4b9d6" }}>{m.jogos}</td>
                <td className="mono" style={{ padding: "8px", textAlign: "right", color: "#b4b9d6" }}>{m.vitorias}</td>
                <td className="mono" style={{ padding: "8px", textAlign: "right", color: "#8b90b3" }}>{fmt(m.apostado)}</td>
                <td className="mono" style={{ padding: "8px", textAlign: "right", color: cor(m.roi) }}>{m.roi.toFixed(1)}%</td>
                <td className="mono" style={{ padding: "8px", textAlign: "right", color: cor(m.lucro), fontWeight: 700 }}>{m.lucro >= 0 ? "+" : ""}{fmt(m.lucro)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  );

  const listaAjuste = ops.filter((o) => !soSemLiga || !o.evento_liga).slice(0, 150);

  return (
    <div>
      <datalist id="dl-times">{todosTimes.map((t) => <option key={t} value={t} />)}</datalist>
      <datalist id="dl-ligas">{todasLigas.map((t) => <option key={t} value={t} />)}</datalist>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <Trophy size={18} color="#00e676" />
        <div style={{ fontSize: 17, fontWeight: 800, color: "#fafafa" }}>Ranking</div>
        <div style={{ flex: 1 }} />
        <div style={{ display: "flex", gap: 4 }}>
          {[["USD", "US$"], ["BRL", "R$"]].map(([v, l]) => <button key={v} onClick={() => setMoeda(v)} style={botao(moeda === v)}>{l}</button>)}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        {[["times", "Times"], ["ligas", "Ligas"], ["ajustar", `Ajustar jogos${semLiga ? ` (${semLiga} sem liga)` : ""}`]].map(([v, l]) => <button key={v} onClick={() => setAba(v)} style={botao(aba === v)}>{l}</button>)}
      </div>

      {loading ? (
        <div style={{ color: "#6b7099", fontSize: 13 }}>Carregando…</div>
      ) : aba !== "ajustar" ? (
        <div style={cardBox}>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 10, alignItems: "center" }}>
            <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "#6b7099", marginRight: 4 }}>Período</span>
              {[["total", "Total"], ["ano", "Este ano"], ["mes", "Este mês"]].map(([v, l]) => <button key={v} onClick={() => setPeriodo(v)} style={botao(periodo === v)}>{l}</button>)}
            </div>
            <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "#6b7099", marginRight: 4 }}>Ordenar</span>
              {[["lucro", "Mais lucro"], ["pior", "Mais prejuízo"], ["roi", "ROI"], ["jogos", "Jogos"]].map(([v, l]) => <button key={v} onClick={() => setOrdem(v)} style={botao(ordem === v)}>{l}</button>)}
            </div>
          </div>
          {aba === "times" ? tabela(rankTimes, "Time") : tabela(rankLigas, "Liga")}
          {aba === "times" && <div style={{ fontSize: 10.5, color: "#6b7099", marginTop: 10 }}>O lucro de cada jogo conta para os dois times envolvidos. Só entram operações finalizadas.</div>}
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
                    <span style={{ color: "#b4b9d6" }}><span className="mono" style={{ color: "#6b7099" }}>{String(o.data).slice(5).split("-").reverse().join("/")}</span> · {o.descricao || "(sem descrição)"}</span>
                    <span className="mono" style={{ color: cor(o.lucro), fontWeight: 700, whiteSpace: "nowrap" }}>{Number(o.lucro) >= 0 ? "+" : ""}{fmt(o.lucro)}</span>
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
