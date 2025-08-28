"use client";

import "./globals.css";
import React, { useMemo, useEffect, useState } from "react";
import { Save, Trash2, Download, Upload, Pencil, Filter, Wallet, Calendar, Users, RefreshCw } from "lucide-react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";

// === Utilidades ===
const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fmt = (n) => BRL.format(Number(n || 0));

function parseValorBR(texto) {
  if (typeof texto === "number") return texto;
  if (!texto) return 0;
  // Aceita "," e "." como separadores, converte para ponto
  const limp = String(texto).replace(/\./g, "").replace(/,/g, ".");
  const v = Number(limp);
  return isNaN(v) ? 0 : v;
}

// Helpers para CSV e validações
function splitLines(texto) {
  // Garante quebra de linha correta em Windows/Mac/Linux
  return String(texto).split(/\r?\n/);
}

function buildCSV(despesas) {
  const headers = ["data", "descricao", "categoria", "valor", "pagoPor", "observacoes", "id"];
  const linhas = despesas.map((d) =>
    headers
      .map((h) => (h === "valor" ? String(d[h]).replace(".", ",") : (d[h] ?? "")))
      .join(";")
  );
  return [headers.join(";"), ...linhas].join("\n");
}

function isRateio100(obj) {
  const total = Object.values(obj || {}).reduce((s, n) => s + Number(n || 0), 0);
  return Math.round(total) === 100;
}

// === Tema fixo (Azul claro + Roxo) ===
const THEME = { primary: "#6366F1", accent: "#A78BFA", bg: "#EEF2FF" }; // indigo 500 + violet 300

// === Categorias fixas ===
const DEFAULT_CATS = [
  { id: "c1", nome: "Fixos", emoji: "📌" },
  { id: "c2", nome: "Conforto", emoji: "🛋️" },
  { id: "c3", nome: "Lazer", emoji: "🎉" },
];

const defaultPessoas = ["Gabriel", "Bianca"]; // para rateio

// === Persistência simples ===
const usePersistedState = (key, initial) => {
  const [state, setState] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : (typeof initial === "function" ? initial() : initial);
    } catch {
      return typeof initial === "function" ? initial() : initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {}
  }, [key, state]);
  return [state, setState];
};

export default function Page() {
  const theme = THEME;

  // Categorias bloqueadas nas 3 fixas
  const [categorias, setCategorias] = usePersistedState("hb_categorias", DEFAULT_CATS);
  useEffect(() => {
    // força manter apenas as 3
    setCategorias(DEFAULT_CATS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // uma vez no mount

  const [despesas, setDespesas] = usePersistedState("hb_despesas", []);
  const [pessoas, setPessoas] = usePersistedState("hb_pessoas", defaultPessoas);

  // Rateio: padrão e por mês (permite desigual e alterável mês a mês)
  const [rateioPadrao, setRateioPadrao] = usePersistedState("hb_rateio_padrao", () => ({ Gabriel: 50, Bianca: 50 }));
  const [rateioPorMes, setRateioPorMes] = usePersistedState("hb_rateio_mes", {}); // { '2025-08': {Gabriel:60, Bianca:40} }

  const [filtroMes, setFiltroMes] = usePersistedState("hb_mes", () => {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${d.getFullYear()}-${m}`; // YYYY-MM
  });
  const [filtroPessoa, setFiltroPessoa] = usePersistedState("hb_filtroPessoa", "Todos");
  const [busca, setBusca] = useState("");

  const rateioAtual = useMemo(() => rateioPorMes[filtroMes] || rateioPadrao, [rateioPorMes, rateioPadrao, filtroMes]);

  const despesasNoMes = useMemo(() => {
    const [ano, mes] = filtroMes.split("-").map(Number);
    return despesas.filter((d) => {
      const dt = new Date(d.data);
      return dt.getFullYear() === ano && dt.getMonth() + 1 === mes;
    });
  }, [despesas, filtroMes]);

  const despesasFiltradas = useMemo(() => {
    return despesasNoMes.filter((d) => {
      const okPessoa = filtroPessoa === "Todos" ? true : d.pagoPor === filtroPessoa;
      const okBusca = busca.trim()
        ? d.descricao?.toLowerCase().includes(busca.toLowerCase()) ||
          categorias.find((c) => c.id === d.categoria)?.nome?.toLowerCase().includes(busca.toLowerCase())
        : true;
      return okPessoa && okBusca;
    });
  }, [despesasNoMes, filtroPessoa, busca, categorias]);

  const totalMes = useMemo(() => despesasNoMes.reduce((s, d) => s + parseValorBR(d.valor), 0), [despesasNoMes]);

  // Pagamentos realizados por pessoa (no mês), considerando "Ambos" como meio a meio
  const pagosPorPessoa = useMemo(() => {
    const base = Object.fromEntries(pessoas.map((p) => [p, 0]));
    for (const d of despesasNoMes) {
      const v = parseValorBR(d.valor);
      if (pessoas.includes(d.pagoPor)) {
        base[d.pagoPor] += v;
      } else if (d.pagoPor === "Ambos") {
        const share = v / pessoas.length;
        for (const p of pessoas) base[p] += share;
      }
    }
    return base; // {Gabriel: x, Bianca: y}
  }, [despesasNoMes, pessoas]);

  // Quanto cada um deveria contribuir = total * pct - já pago
  const contribuicoesSugeridas = useMemo(() => {
    const out = {};
    for (const p of pessoas) {
      const pct = Number((rateioAtual?.[p] ?? 0) / 100);
      const devido = totalMes * pct;
      const pago = pagosPorPessoa[p] || 0;
      out[p] = devido - pago; // se negativo, a receber
    }
    return out; // valores podem ser negativos
  }, [pessoas, rateioAtual, totalMes, pagosPorPessoa]);

  const porCategoria = useMemo(() => {
    const mapa = new Map();
    for (const d of despesasFiltradas) {
      const cat = categorias.find((c) => c.id === d.categoria);
      const key = cat ? `${cat.emoji} ${cat.nome}` : "Sem categoria";
      mapa.set(key, (mapa.get(key) || 0) + parseValorBR(d.valor));
    }
    return Array.from(mapa, ([nome, valor]) => ({ nome, valor }));
  }, [despesasFiltradas, categorias]);

  const cores = [theme.primary, theme.accent, "#A5B4FC", "#93C5FD", "#C4B5FD", "#BAE6FD", "#DDD6FE", "#E0E7FF"]; // paleta derivada

  function adicionarDespesa(nova) {
    setDespesas((arr) => [...arr, { id: crypto.randomUUID(), ...nova }]);
  }
  function atualizarDespesa(id, upd) {
    setDespesas((arr) => arr.map((d) => (d.id === id ? { ...d, ...upd } : d)));
  }
  function removerDespesa(id) {
    setDespesas((arr) => arr.filter((d) => d.id !== id));
  }

  function exportarCSV() {
    const csv = buildCSV(despesas);
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `despesas_${filtroMes}.csv`;
    a.click();
  }

  function importarCSV(evt) {
    const file = evt.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const texto = String(reader.result);
      const linhas = splitLines(texto).filter(Boolean);
      const [header, ...rows] = linhas;
      const cols = header.split(";").map((c) => c.trim());
      const idx = (nome) => cols.indexOf(nome);
      const novas = rows.map((ln) => {
        const c = ln.split(";");
        return {
          data: c[idx("data")] || new Date().toISOString().slice(0, 10),
          descricao: c[idx("descricao")] || "",
          categoria: c[idx("categoria")] || "",
          valor: parseValorBR(c[idx("valor")]),
          pagoPor: c[idx("pagoPor")] || pessoas[0] || "Gabriel",
          observacoes: c[idx("observacoes")] || "",
          id: c[idx("id")] || crypto.randomUUID(),
        };
      });
      setDespesas(novas);
    };
    reader.readAsText(file, "utf-8");
  }

  function resetarDados() {
    if (!confirm("Tem certeza que deseja zerar TUDO?")) return;
    setCategorias(DEFAULT_CATS);
    setDespesas([]);
    setPessoas(defaultPessoas);
    setRateioPadrao({ Gabriel: 50, Bianca: 50 });
    setRateioPorMes({});
  }

  // Salvar/aplicar rateio
  function salvarRateioMes(novo) {
    setRateioPorMes((m) => ({ ...m, [filtroMes]: novo }));
  }

  return (
    <div className="min-h-screen p-4 md:p-8" style={{ background: theme.bg }}>
      <div className="max-w-6xl mx-auto">
        <header className="mb-6">
          <h1 className="text-2xl md:text-4xl font-bold" style={{ color: theme.primary }}>
            💸 Controle da Casa — Gabriel & Bianca
          </h1>
          <p className="text-sm text-gray-600">Rateio automático e quem paga quanto — sem briga. 😉</p>
        </header>

        {/* Painel superior */}
        <div className="grid md:grid-cols-4 gap-4 mb-6">
          <Card>
            <div className="flex items-center gap-2"><Wallet size={18} /><span className="font-semibold">Total do mês</span></div>
            <div className="text-2xl mt-2" style={{ color: theme.primary }}>{fmt(totalMes)}</div>
          </Card>
          <Card>
            <div className="flex items-center gap-2"><Calendar size={18} /><span className="font-semibold">Mês</span></div>
            <input type="month" value={filtroMes} onChange={(e) => setFiltroMes(e.target.value)} className="mt-2 w-full border rounded px-2 py-1" />
          </Card>
          <Card>
            <div className="flex items-center gap-2"><Users size={18} /><span className="font-semibold">Pago por</span></div>
            <select value={filtroPessoa} onChange={(e) => setFiltroPessoa(e.target.value)} className="mt-2 w-full border rounded px-2 py-1">
              {["Todos", ...pessoas].map((p) => <option key={p}>{p}</option>)}
            </select>
          </Card>
          <Card>
            <div className="flex items-center gap-2"><Filter size={18} /><span className="font-semibold">Busca</span></div>
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Descrição ou categoria" className="mt-2 w-full border rounded px-2 py-1" />
          </Card>
        </div>

        {/* Contribuições sugeridas */}
        <div className="grid md:grid-cols-2 gap-4 mb-6">
          {pessoas.map((p) => {
            const v = contribuicoesSugeridas[p] || 0;
            const texto = v >= 0 ? `Depositar ${fmt(v)}` : `A receber ${fmt(Math.abs(v))}`;
            return (
              <Card key={p}>
                <div className="flex items-center justify-between">
                  <div className="font-semibold" style={{ color: theme.primary }}>{p}</div>
                  <span className="text-xs text-gray-500">{rateioAtual?.[p] ?? 0}%</span>
                </div>
                <div className="text-xl mt-1">{texto}</div>
                <div className="text-xs text-gray-500">Baseado em todas as despesas de {filtroMes}</div>
              </Card>
            );
          })}
        </div>

        {/* Conteúdo principal */}
        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <h2 className="text-lg font-semibold mb-3" style={{ color: theme.primary }}>Adicionar despesa</h2>
              <DespesaForm categorias={categorias} pessoas={[...pessoas, "Ambos"]} onSubmit={(dados) => {
                // Data automática no momento do lançamento
                const hoje = new Date().toISOString().slice(0, 10);
                adicionarDespesa({ ...dados, data: hoje });
              }} />
              <div className="flex items-center gap-3 mt-3">
                <button onClick={exportarCSV} className="btn-outline" style={{ borderColor: theme.primary, color: theme.primary }}><Download size={16} /> Exportar CSV</button>
                <label className="btn-outline cursor-pointer" style={{ borderColor: theme.primary, color: theme.primary }}><Upload size={16} /> Importar CSV
                  <input type="file" accept=".csv" className="hidden" onChange={importarCSV} />
                </label>
                <button onClick={resetarDados} className="btn-danger ms-auto"><RefreshCw size={16} /> Zerar tudo</button>
              </div>
            </Card>

            <Card>
              <h2 className="text-lg font-semibold mb-3" style={{ color: theme.primary }}>Despesas do mês</h2>
              <TabelaDespesas itens={despesasFiltradas} categorias={categorias} onEdit={atualizarDespesa} onDelete={removerDespesa} theme={theme} />
            </Card>
          </div>

          <div className="space-y-6">
            <Card>
              <h2 className="text-lg font-semibold mb-3" style={{ color: theme.primary }}>Categorias (fixas)</h2>
              <ListaCategorias categorias={categorias} />
            </Card>

            <Card>
              <h2 className="text-lg font-semibold mb-3" style={{ color: theme.primary }}>Rateio (percentual)</h2>
              <RateioEditor pessoas={pessoas} rateioAtual={rateioAtual} onSalvarMes={salvarRateioMes} onSalvarPadrao={setRateioPadrao} theme={theme} />
              <p className="text-xs text-gray-500 mt-2">Fica registrado para {filtroMes}. Pode mudar nos próximos meses. O cálculo considera tudo que cada um já pagou no mês.</p>
            </Card>

            <Card>
              <h2 className="text-lg font-semibold mb-3" style={{ color: theme.primary }}>Resumo por categoria</h2>
              <div className="h-64">
                {porCategoria.length === 0 ? (
                  <p className="text-sm text-gray-500">Sem dados para o mês selecionado.</p>
                ) : (
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie dataKey="valor" data={porCategoria} label={({ name }) => name}>
                        {porCategoria.map((entry, idx) => (
                          <Cell key={`c-${idx}`} fill={cores[idx % cores.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v) => fmt(v)} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
              <ul className="mt-3 space-y-1">
                {porCategoria.map((c, i) => (
                  <li key={i} className="flex justify-between text-sm">
                    <span>{c.nome}</span>
                    <span className="font-semibold">{fmt(c.valor)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>

        <footer className="mt-8 text-xs text-gray-500">
          <p>Dados salvos apenas no seu navegador. Depois a gente pluga num banco (Supabase) se quiserem.</p>
          <TestSuite />
        </footer>
      </div>

      <style>{`
        .btn,
        .btn-outline,
        .btn-danger {
          display: inline-flex;
          align-items: center;
          gap: .5rem;
          padding: .5rem .75rem;
          border-radius: .75rem;
          font-weight: 600;
          transition: transform .04s ease;
          user-select: none;
        }
        .btn { background: ${THEME.primary}; color: white; }
        .btn-outline { border: 1px solid ${THEME.primary}; color: ${THEME.primary}; background: white; }
        .btn-danger { border: 1px solid #b91c1c; color: #b91c1c; background: white; }
        .btn:active, .btn-outline:active, .btn-danger:active { transform: translateY(1px); }
      `}</style>
    </div>
  );
}

function Card({ children }) {
  return <div className="bg-white rounded-2xl shadow p-4 md:p-5">{children}</div>;
}

function DespesaForm({ categorias, pessoas, onSubmit }) {
  const [form, setForm] = useState(() => ({
    descricao: "",
    categoria: categorias[0]?.id || "",
    valor: "",
    pagoPor: pessoas[0] || "Gabriel", // padrão primeiro nome
    observacoes: "",
  }));

  function handleChange(e) {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: name === "valor" ? value : value }));
  }

  function salvar(e) {
    e.preventDefault();
    if (!form.descricao || !form.categoria || !form.valor) return alert("Preencha descrição, categoria e valor");
    const nova = { ...form, valor: parseValorBR(form.valor) };
    onSubmit(nova); // data é definida automaticamente no App
    setForm((f) => ({ ...f, descricao: "", valor: "", observacoes: "" }));
  }

  return (
    <form onSubmit={salvar} className="grid md:grid-cols-7 gap-3">
      {/* Data removida do formulário: agora é automática */}
      <input name="descricao" value={form.descricao} onChange={handleChange} placeholder="Descrição" className="border rounded px-2 py-1 md:col-span-2" />
      <select name="categoria" value={form.categoria} onChange={handleChange} className="border rounded px-2 py-1 md:col-span-2">
        {categorias.map((c) => (
          <option key={c.id} value={c.id}>
            {c.emoji} {c.nome}
          </option>
        ))}
      </select>
      <input name="valor" value={form.valor} onChange={handleChange} placeholder="Valor (ex: 123,45)" className="border rounded px-2 py-1 md:col-span-1" />
      <select name="pagoPor" value={form.pagoPor} onChange={handleChange} className="border rounded px-2 py-1 md:col-span-2">
        {pessoas.concat("Ambos").map((p) => (
          <option key={p}>{p}</option>
        ))}
      </select>
      <input name="observacoes" value={form.observacoes} onChange={handleChange} placeholder="Observações (opcional)" className="border rounded px-2 py-1 md:col-span-7" />
      <div className="md:col-span-7">
        <button className="btn" type="submit">
          <Save size={16} /> Salvar
        </button>
      </div>
    </form>
  );
}

function TabelaDespesas({ itens, categorias, onEdit, onDelete, theme }) {
  const [editandoId, setEditandoId] = useState(null);
  const [tmp, setTmp] = useState({});

  function iniciarEdicao(item) {
    setEditandoId(item.id);
    setTmp({ ...item, valor: String(item.valor).replace(".", ",") });
  }
  function cancelar() {
    setEditandoId(null);
    setTmp({});
  }
  function salvar() {
    onEdit(editandoId, { ...tmp, valor: parseValorBR(tmp.valor) });
    cancelar();
  }

  const nomeCategoria = (id) => categorias.find((c) => c.id === id)?.nome || "—";
  const emojiCategoria = (id) => categorias.find((c) => c.id === id)?.emoji || "";

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-gray-600">
            <th className="py-2">Data</th>
            <th>Descrição</th>
            <th>Categoria</th>
            <th className="text-right">Valor</th>
            <th>Pago por</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {itens.length === 0 && (
            <tr>
              <td colSpan={6} className="py-6 text-center text-gray-400">
                Nada por aqui ainda… 🌵
              </td>
            </tr>
          )}
          {itens.map((d) => (
            <tr key={d.id} className="border-t">
              <td className="py-2">{new Date(d.data).toLocaleDateString("pt-BR")}</td>
              <td>
                {editandoId === d.id ? (
                  <input className="border rounded px-2 py-1 w-full" value={tmp.descricao} onChange={(e) => setTmp((t) => ({ ...t, descricao: e.target.value }))} />
                ) : (
                  d.descricao
                )}
              </td>
              <td>
                {editandoId === d.id ? (
                  <select className="border rounded px-2 py-1" value={tmp.categoria} onChange={(e) => setTmp((t) => ({ ...t, categoria: e.target.value }))}>
                    {categorias.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.emoji} {c.nome}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span>
                    {emojiCategoria(d.categoria)} {nomeCategoria(d.categoria)}
                  </span>
                )}
              </td>
              <td className="text-right">
                {editandoId === d.id ? (
                  <input className="border rounded px-2 py-1 text-right" value={tmp.valor} onChange={(e) => setTmp((t) => ({ ...t, valor: e.target.value }))} />
                ) : (
                  fmt(d.valor)
                )}
              </td>
              <td>
                {editandoId === d.id ? (
                  <select className="border rounded px-2 py-1" value={tmp.pagoPor} onChange={(e) => setTmp((t) => ({ ...t, pagoPor: e.target.value }))}>
                    {["Gabriel", "Bianca", "Ambos"].map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                ) : (
                  d.pagoPor
                )}
              </td>
              <td className="text-right">
                {editandoId === d.id ? (
                  <div className="flex gap-2 justify-end">
                    <button className="btn" onClick={salvar}>
                      <Save size={14} />Salvar
                    </button>
                    <button className="btn-outline" style={{ borderColor: theme.primary, color: theme.primary }} onClick={cancelar}>
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2 justify-end">
                    <button className="btn-outline" style={{ borderColor: theme.primary, color: theme.primary }} onClick={() => iniciarEdicao(d)}>
                      <Pencil size={14} />
                    </button>
                    <button className="btn-danger" onClick={() => onDelete(d.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ListaCategorias({ categorias }) {
  return (
    <ul className="space-y-2">
      {categorias.map((c) => (
        <li key={c.id} className="flex items-center justify-between border rounded-lg px-3 py-2">
          <span>
            {c.emoji} {c.nome}
          </span>
        </li>
      ))}
    </ul>
  );
}

function RateioEditor({ pessoas, rateioAtual, onSalvarMes, onSalvarPadrao, theme }) {
  const [val, setVal] = useState(() => ({ ...pessoas.reduce((acc, p) => ({ ...acc, [p]: rateioAtual?.[p] ?? 100 / pessoas.length }), {}) }));

  useEffect(() => {
    setVal({ ...pessoas.reduce((acc, p) => ({ ...acc, [p]: rateioAtual?.[p] ?? 100 / pessoas.length }), {}) });
  }, [rateioAtual, pessoas]);

  const totalPct = Object.values(val).reduce((s, n) => s + Number(n || 0), 0);
  const valido = Math.round(totalPct) === 100;

  function atualizar(p, v) {
    setVal((curr) => ({ ...curr, [p]: Number(v) }));
  }

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        {pessoas.map((p) => (
          <div key={p} className="flex items-center gap-2">
            <label className="w-20 text-sm">{p}</label>
            <input type="number" className="border rounded px-2 py-1 w-24" value={val[p] ?? 0} onChange={(e) => atualizar(p, e.target.value)} />
            <span className="text-sm">%</span>
          </div>
        ))}
      </div>
      <div className="mt-2 text-sm">
        Total: <b style={{ color: valido ? theme.primary : "#b91c1c" }}>{totalPct}%</b> {valido ? "" : "(precisa fechar 100%)"}
      </div>
      <div className="flex gap-2 mt-3">
        <button disabled={!valido} className="btn" onClick={() => onSalvarMes(val)}>
          <Save size={14} /> Salvar para este mês
        </button>
        <button disabled={!valido} className="btn-outline" style={{ borderColor: theme.primary, color: theme.primary }} onClick={() => onSalvarPadrao(val)}>
          Definir como padrão
        </button>
      </div>
    </div>
  );
}

// === Testes rápidos (smoke tests) ===
function TestSuite() {
  const [report, setReport] = useState(null);
  useEffect(() => {
    const results = [];
    const assert = (name, cond) => results.push({ name, ok: !!cond });

    // parseValorBR
    assert("parseValorBR 1.234,56 => 1234.56", parseValorBR("1.234,56") === 1234.56);
    assert("parseValorBR 1234,56 => 1234.56", parseValorBR("1234,56") === 1234.56);
    assert("parseValorBR 1234.56 => 1234.56", parseValorBR("1234.56") === 1234.56);

    // splitLines
    assert("splitLines CRLF e LF", splitLines("a\nb\r\nc").length === 3);

    // buildCSV
    const fake = [
      { data: "2025-08-01", descricao: "Teste 1", categoria: "c1", valor: 10.5, pagoPor: "Gabriel", observacoes: "", id: "1" },
      { data: "2025-08-02", descricao: "Teste 2", categoria: "c2", valor: 20, pagoPor: "Bianca", observacoes: "", id: "2" },
    ];
    const csv = buildCSV(fake);
    assert("CSV com 2 linhas + header", splitLines(csv).length === 3);

    // Rateio e depósito (cenário controlado)
    const pessoas = ["Gabriel", "Bianca"]; const rateio = { Gabriel: 60, Bianca: 40 };
    const despesasMes = [
      { valor: 120, pagoPor: "Gabriel", data: "2025-08-01" },
      { valor: 30, pagoPor: "Bianca", data: "2025-08-02" },
      { valor: 100, pagoPor: "Ambos", data: "2025-08-03" },
      { valor: 50, pagoPor: "Gabriel", data: "2025-08-04" },
    ];
    const total = despesasMes.reduce((s, d) => s + d.valor, 0); // 300
    const pagos = despesasMes.reduce((acc, d) => { if (!acc.Gabriel) { acc.Gabriel = 0; acc.Bianca = 0;} if (d.pagoPor === "Gabriel") acc.Gabriel += d.valor; else if (d.pagoPor === "Bianca") acc.Bianca += d.valor; else { acc.Gabriel += d.valor/2; acc.Bianca += d.valor/2; } return acc; }, {});
    const devidoGabriel = total * (rateio.Gabriel/100) - pagos.Gabriel; // 180 - (120+50+50) = -40 => a receber 40
    const devidoBianca = total * (rateio.Bianca/100) - pagos.Bianca; // 120 - (30+50) = 40 => depositar 40
    assert("Depósito Gabriel a receber 40", Math.round(devidoGabriel) === -40);
    assert("Depósito Bianca depositar 40", Math.round(devidoBianca) === 40);

    setReport({ passed: results.every((r) => r.ok), results });
  }, []);

  if (!report) return null;
  return (
    <div className="mt-2">
      <div className="text-xs">
        Self-tests: {report.passed ? "✅ ok" : "❌ falhou"} ({report.results.filter((r) => r.ok).length}/{report.results.length})
      </div>
      {!report.passed && (
        <ul className="text-xs list-disc ml-5">
          {report.results.filter((r) => !r.ok).map((r, i) => (
            <li key={i}>{r.name}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
