import { useEffect, useState, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { 
  Calendar, Users, AlertTriangle, CheckCircle, XCircle, 
  TrendingUp, Activity, DollarSign, Stethoscope, Clock, FileText, Award, Filter
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { 
  format, startOfMonth, endOfMonth, startOfDay, endOfDay, 
  startOfWeek, endOfWeek, subDays, eachDayOfInterval 
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { 
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as ChartTooltip, ResponsiveContainer, 
  PieChart, Pie, Cell, BarChart, Bar, Legend
} from 'recharts';

import DashboardFisio from "./DashboardFisio";
import DashboardSecretaria from "./DashboardSecretaria";

const CORES_PIZZA = ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ec4899'];

type FiltroPeriodo = "dia" | "semana" | "mes" | "personalizado";

// 🔥 DATA DE CORTE — mesma do EvolucoesPendentes
const DATA_CORTE = new Date("2026-10-01T00:00:00");

export default function Dashboard() {
  const { user, isFisio, isSecretaria, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [nome, setNome] = useState("");
  const [loading, setLoading] = useState(true);

  const [filtroPeriodo, setFiltroPeriodo] = useState<FiltroPeriodo>("mes");
  const [dataInicio, setDataInicio] = useState(format(startOfMonth(new Date()), "yyyy-MM-dd"));
  const [dataFim, setDataFim] = useState(format(endOfMonth(new Date()), "yyyy-MM-dd"));

  // ===== Estados de Auditoria =====
  const [faltasPendentes, setFaltasPendentes] = useState<any[]>([]);
  const [evolucoesAtrasadas, setEvolucoesAtrasadas] = useState<any[]>([]);
  const [evolucoesPorProfissional, setEvolucoesPorProfissional] = useState<{ id: string; nome: string; cor: string | null; count: number }[]>([]);
  const [totalEvolucoesPendentes, setTotalEvolucoesPendentes] = useState(0);
  const [guiasRenovar, setGuiasRenovar] = useState<any[]>([]);

  // ===== Estados de BI =====
  const [atendimentosPeriodo, setAtendimentosPeriodo] = useState<any[]>([]);
  const [distribuicaoConvenios, setDistribuicaoConvenios] = useState<any[]>([]);
  const [totalPac, setTotalPac] = useState(0);
  const [pacAtivos, setPacAtivos] = useState(0);
  const [totalProf, setTotalProf] = useState(0);
  const [atendPrevistosHoje, setAtendPrevistosHoje] = useState(0);
  const [atendRealizadosHoje, setAtendRealizadosHoje] = useState(0);
  const [repassesPend, setRepassesPend] = useState(0);
  const [repassesPg, setRepassesPg] = useState(0);
  const [faturamento, setFaturamento] = useState(0);
  const [avaliacoes, setAvaliacoes] = useState(0);
  const [novosTratamentos, setNovosTratamentos] = useState(0);
  const [novosTratamentosManual, setNovosTratamentosManual] = useState(0);
  const [altas, setAltas] = useState(0);
  const [topAltasProfissionais, setTopAltasProfissionais] = useState<{ nome: string; count: number }[]>([]);
  const [topProfissionais, setTopProfissionais] = useState<{ nome: string; count: number }[]>([]);
  const [topServicos, setTopServicos] = useState<{ nome: string; count: number }[]>([]);
  const [medicosCadastrados, setMedicosCadastrados] = useState(0);
  const [medicosVisitados, setMedicosVisitados] = useState(0);
  const [pacotesAtivos, setPacotesAtivos] = useState(0);
  const [alertasEstoque, setAlertasEstoque] = useState(0);
  const [dadosGraficoLinha, setDadosGraficoLinha] = useState<{ dia: string; faltas: number; realizados: number; cancelados: number; remarcados: number }[]>([]);

  const periodo = useMemo(() => {
    const hoje = new Date();
    let inicio: Date;
    let fim: Date;

    if (filtroPeriodo === "dia") {
      inicio = startOfDay(hoje);
      fim = endOfDay(hoje);
    } else if (filtroPeriodo === "semana") {
      inicio = startOfWeek(hoje, { weekStartsOn: 1 });
      fim = endOfWeek(hoje, { weekStartsOn: 1 });
    } else if (filtroPeriodo === "mes") {
      inicio = startOfMonth(hoje);
      fim = endOfMonth(hoje);
    } else {
      inicio = dataInicio ? startOfDay(new Date(dataInicio + "T00:00:00")) : startOfMonth(hoje);
      fim = dataFim ? endOfDay(new Date(dataFim + "T00:00:00")) : endOfMonth(hoje);
    }

    return {
      inicio: inicio.toISOString(),
      fim: fim.toISOString(),
      inicioDate: inicio,
      fimDate: fim,
    };
  }, [filtroPeriodo, dataInicio, dataFim]);

  const labelPeriodo = useMemo(() => {
    if (filtroPeriodo === "dia") return "Hoje";
    if (filtroPeriodo === "semana") return "Esta Semana";
    if (filtroPeriodo === "mes") return "Este Mês";
    if (!dataInicio || !dataFim) return "Período Personalizado";
    return `${format(new Date(dataInicio + "T00:00:00"), "dd/MM/yy")} a ${format(new Date(dataFim + "T00:00:00"), "dd/MM/yy")}`;
  }, [filtroPeriodo, dataInicio, dataFim]);

  useEffect(() => {
    async function carregarDashboard() {
      if (!user) return;
      setLoading(true);
      try {
        const { data: prof } = await supabase.from("profiles").select("nome_completo").eq("id", user.id).maybeSingle();
        setNome(prof?.nome_completo?.split(" ")[0] ?? "");

        if ((isSecretaria && !isAdmin) || (isFisio && !isAdmin && !isSecretaria)) {
          setLoading(false);
          return;
        }

        const agora = new Date();
        const inicioPeriodo = periodo.inicio;
        const fimPeriodo = periodo.fim;
        const inicioDia = startOfDay(agora).toISOString();
        const fimDia = endOfDay(agora).toISOString();

        const { data: servicoAvaliacao } = await supabase
          .from("servicos")
          .select("id")
          .ilike("nome", "%avaliação%")
          .limit(1)
          .maybeSingle();
        const servicoAvaliacaoId = servicoAvaliacao?.id;

        const [
          resFaltas,
          resEvolucoes,
          resGuias,
          resAtendPeriodo,
          resSessoesPlano,
          resPacotesLookup,
          { count: totalPacCount },
          { count: pacAtivosCount },
          { count: totalProfCount },
          { data: atendHojeData },
          { data: repassesData },
          { count: medCount },
          { data: medVisitados },
          { data: pacotesData },
          { data: estoqueData },
          { data: pagamentosData },
          { data: pacotesAvaliacao },
          { data: pacientesManual },
          { data: pacientesAvaliacao },
          { data: pacientesSessao },
          { data: altasData },
        ] = await Promise.all([
          supabase.from("atendimentos").select("id, data_inicio, paciente:pacientes(nome), profissional:profissionais(nome)").eq("status", "faltou"),
          supabase.from("atendimentos").select("id, data_inicio, profissional_id, profissional:profissionais(id, nome, cor_agenda)").eq("status", "realizado").lt("data_inicio", new Date(agora.getTime() - 48 * 60 * 60 * 1000).toISOString()).gte("data_inicio", DATA_CORTE.toISOString()),
          supabase.from("paciente_pacotes").select("id, paciente_id, sessoes_restantes, autorizacao:autorizacoes(plano), paciente:pacientes(nome)").not("autorizacao_id", "is", null).eq("status_renovacao", "vai_renovar"),
          // Base do gráfico: TODOS os status do período. Os KPIs abaixo filtram
          // explicitamente por status, então nada muda de significado por incluir
          // remarcado/cancelado aqui — eles só passam a aparecer nas séries.
          supabase.from("atendimentos").select("id, data_inicio, status, profissional_id, servico_id, profissional:profissionais(nome), servico:servicos(nome)").gte("data_inicio", inicioPeriodo).lte("data_inicio", fimPeriodo),
          // Pizza: sessões REALIZADAS no período (não pacotes acumulados).
          supabase.from("atendimentos").select("id, paciente_pacote_id").eq("status", "realizado").gte("data_inicio", inicioPeriodo).lte("data_inicio", fimPeriodo),
          // Lookup pacote -> plano da guia, para classificar as sessões acima.
          supabase.from("paciente_pacotes").select("id, autorizacao:autorizacoes(plano)"),
          supabase.from("pacientes").select("id", { count: "exact", head: true }),
          supabase.from("pacientes").select("id", { count: "exact", head: true }).eq("ativo", true),
          supabase.from("profissionais").select("id", { count: "exact", head: true }).eq("ativo", true),
          supabase.from("atendimentos").select("id, status").gte("data_inicio", inicioDia).lte("data_inicio", fimDia).not("status", "in", '("remarcado","cancelado")'),          
          supabase.from("repasses_atendimento").select("id, valor_repasse, status").gte("created_at", inicioPeriodo).lte("created_at", fimPeriodo),
          supabase.from("medicos").select("id", { count: "exact", head: true }),
          supabase.from("medicos").select("id, ultima_visita").not("ultima_visita", "is", null),
          supabase.from("paciente_pacotes").select("id, sessoes_restantes").gt("sessoes_restantes", 0),
          supabase.from("estoque_insumos").select("id, quantidade_atual, quantidade_minima"),
          // 🔥 CORREÇÃO FATURAMENTO: Só pacientes (ignora repasses e contas)
          supabase.from("pagamentos").select("valor, data_pagamento").gte("data_pagamento", format(periodo.inicioDate, "yyyy-MM-dd")).lte("data_pagamento", format(periodo.fimDate, "yyyy-MM-dd")).not("paciente_id", "is", null),
                    // 🔥 NOVO: Busca os pacotes/serviços que são avaliação
          supabase.from("paciente_pacotes").select("id, servico_id, pacote_id").eq("servico_id", servicoAvaliacaoId || ""),
          supabase.from("pacientes").select("id").gte("data_inicio_tratamento", format(periodo.inicioDate, "yyyy-MM-dd")).lte("data_inicio_tratamento", format(periodo.fimDate, "yyyy-MM-dd")),
          supabase.from("atendimentos").select("paciente_id").eq("servico_id", servicoAvaliacaoId || "").eq("status", "realizado").gte("data_inicio", inicioPeriodo).lte("data_inicio", fimPeriodo),
          servicoAvaliacaoId ? supabase.from("atendimentos").select("paciente_id").not("servico_id", "eq", servicoAvaliacaoId).eq("status", "realizado").gte("data_inicio", inicioPeriodo).lte("data_inicio", fimPeriodo) : supabase.from("atendimentos").select("paciente_id", { count: "exact", head: true }).limit(0),
          supabase.from("prontuarios").select("id, created_at, paciente_id, profissional_id, profissional:profissionais(nome)").eq("alta_medica", true).gte("created_at", inicioPeriodo).lte("created_at", fimPeriodo),
        ]);

        const atendPeriodo = resAtendPeriodo.data ?? [];
        const realizados = atendPeriodo.filter((a) => a.status === "realizado");

        const atendHojeLista = atendHojeData ?? [];
        const previstosHoje = atendHojeLista.length;
        const realizadosHoje = atendHojeLista.filter((a) => a.status === "realizado").length;

        const repasses = repassesData ?? [];
        const repassesPendSum = repasses.filter((r) => r.status === "pendente").reduce((s, r) => s + Number(r.valor_repasse), 0);
        const repassesPgSum = repasses.filter((r) => r.status === "pago").reduce((s, r) => s + Number(r.valor_repasse), 0);

        const faturamentoSum = (pagamentosData ?? []).reduce((s, p) => s + Number(p.valor), 0);
        const alertas = (estoqueData ?? []).filter((i) => Number(i.quantidade_atual) <= Number(i.quantidade_minima)).length;

        const manualCount = pacientesManual?.length || 0;
        const pacientesComAvaliacao = pacientesAvaliacao?.map((a: any) => a.paciente_id) || [];
        const pacientesComSessao = pacientesSessao?.map((a: any) => a.paciente_id) || [];
        const automaticos = pacientesComAvaliacao.filter((id: string) => pacientesComSessao.includes(id));
        const automaticosFiltrados = automaticos.filter((id: string) => !pacientesManual?.some((p: any) => p.id === id));
        const novosTratamentosTotal = manualCount + automaticosFiltrados.length;

        const altasPeriodo = altasData ?? [];
        const altasCount = altasPeriodo.length;
        const altaMap = new Map<string, number>();
        altasPeriodo.forEach((a: any) => {
          const nome = a.profissional?.nome ?? "—";
          altaMap.set(nome, (altaMap.get(nome) ?? 0) + 1);
        });
        const topAltas = [...altaMap.entries()].map(([nome, count]) => ({ nome, count })).sort((a, b) => b.count - a.count);

        const profMap = new Map<string, number>();
        realizados.forEach((a: any) => {
          const nome = a.profissional?.nome ?? "—";
          profMap.set(nome, (profMap.get(nome) ?? 0) + 1);
        });
        const topProf = [...profMap.entries()].map(([nome, count]) => ({ nome, count })).sort((a, b) => b.count - a.count).slice(0, 5);

        const servMap = new Map<string, number>();
        realizados.forEach((a: any) => {
          const nome = a.servico?.nome ?? "Sem serviço";
          servMap.set(nome, (servMap.get(nome) ?? 0) + 1);
        });
        const topServ = [...servMap.entries()].map(([nome, count]) => ({ nome, count })).sort((a, b) => b.count - a.count).slice(0, 5);

        // Séries separadas por status. Falta = faltou + falta_abonada; cancelado
        // tem série própria (não é falta); remarcado é histórico e aparece
        // separado, para não poluir as outras séries.
        const porDiaDetalhado: { dia: string; faltas: number; realizados: number; cancelados: number; remarcados: number }[] = [];

        if (filtroPeriodo === "dia") {
          const horasMap: Record<string, { faltas: number; realizados: number; cancelados: number; remarcados: number }> = {};
          for (let h = 7; h <= 21; h++) {
            const label = `${h.toString().padStart(2, "0")}h`;
            horasMap[label] = { faltas: 0, realizados: 0, cancelados: 0, remarcados: 0 };
          }
          atendPeriodo.forEach((a) => {
            const h = new Date(a.data_inicio).getHours();
            const label = `${h.toString().padStart(2, "0")}h`;
            if (horasMap[label]) {
              if (a.status === "faltou" || a.status === "falta_abonada") horasMap[label].faltas++;
              if (a.status === "realizado") horasMap[label].realizados++;
              if (a.status === "cancelado") horasMap[label].cancelados++;
              if (a.status === "remarcado") horasMap[label].remarcados++;
            }
          });
          Object.entries(horasMap).forEach(([dia, v]) => porDiaDetalhado.push({ dia, ...v }));
        } else {
          const dias = eachDayOfInterval({ start: periodo.inicioDate, end: periodo.fimDate });
          const diasLimitados = dias.length > 60 ? dias.slice(-60) : dias;

          diasLimitados.forEach((dia) => {
            const diaISO = format(dia, "yyyy-MM-dd");
            const label = format(dia, "dd/MM");
            const diaAtend = atendPeriodo.filter((a) => a.data_inicio.startsWith(diaISO));
            porDiaDetalhado.push({
              dia: label,
              faltas: diaAtend.filter(a => a.status === "faltou" || a.status === "falta_abonada").length,
              realizados: diaAtend.filter(a => a.status === "realizado").length,
              cancelados: diaAtend.filter(a => a.status === "cancelado").length,
              remarcados: diaAtend.filter(a => a.status === "remarcado").length,
            });
          });
        }

        const trintaDias = format(subDays(agora, 30), "yyyy-MM-dd");
        const medVisRecentes = (medVisitados ?? []).filter((m: any) => m.ultima_visita && m.ultima_visita >= trintaDias).length;

        // Pizza: sessões REALIZADAS no período, por plano da guia autorizada
        // do pacote da sessão. Pacote sem guia = Particular; sessão sem pacote
        // = "Sem pacote". Antes contava pacotes acumulados desde o começo,
        // sem filtro de período, e por isso a pizza nunca mudava.
        const planoPorPacote = new Map<string, string>();
        (resPacotesLookup.data || []).forEach((p: any) => {
          planoPorPacote.set(p.id, p.autorizacao?.plano || "Particular");
        });
        const contagemPlanos: Record<string, number> = {};
        (resSessoesPlano.data || []).forEach((s: any) => {
          const plano = s.paciente_pacote_id
            ? (planoPorPacote.get(s.paciente_pacote_id) || "Particular")
            : "Sem pacote";
          contagemPlanos[plano] = (contagemPlanos[plano] || 0) + 1;
        });

        setFaltasPendentes(resFaltas.data || []);
        
        const atendidos = resEvolucoes.data || [];
        const idsAtend = atendidos.map((a: any) => a.id);
        
        let comEvolucao = new Set<string>();
        if (idsAtend.length > 0) {
          const { data: pronts } = await supabase
            .from("prontuarios")
            .select("atendimento_id")
            .eq("tipo", "evolucao")
            .in("atendimento_id", idsAtend);
          comEvolucao = new Set((pronts || []).map((p: any) => p.atendimento_id).filter(Boolean));
        }

        const semEvolucao = atendidos.filter((a: any) => !comEvolucao.has(a.id));

        const porProf = new Map<string, { id: string; nome: string; cor: string | null; count: number }>();
        semEvolucao.forEach((a: any) => {
          const profId = a.profissional_id;
          if (!profId) return;
          const nome = a.profissional?.nome || "—";
          const cor = a.profissional?.cor_agenda || null;
          if (!porProf.has(profId)) {
            porProf.set(profId, { id: profId, nome, cor, count: 0 });
          }
          porProf.get(profId)!.count++;
        });

        const lista = Array.from(porProf.values()).sort((a, b) => b.count - a.count);
        setEvolucoesPorProfissional(lista);
        setTotalEvolucoesPendentes(semEvolucao.length);
        setEvolucoesAtrasadas(semEvolucao.slice(0, 10));
        setGuiasRenovar(resGuias.data || []);
        setAtendimentosPeriodo(atendPeriodo);
        setDistribuicaoConvenios(Object.entries(contagemPlanos).map(([name, value]) => ({ name, value })).filter(i => i.value > 0));

        setTotalPac(totalPacCount ?? 0);
        setPacAtivos(pacAtivosCount ?? 0);
        setTotalProf(totalProfCount ?? 0);
        setAtendPrevistosHoje(previstosHoje);
        setAtendRealizadosHoje(realizadosHoje);

        setRepassesPend(repassesPendSum);
        setRepassesPg(repassesPgSum);
        setFaturamento(faturamentoSum);
                // 🔥 NOVO CÁLCULO DE AVALIAÇÕES
        const idsPacotesAvaliacao = pacotesAvaliacao?.map((p: any) => p.id) || [];
        let qtdAvaliacoes = 0;
        
        if (idsPacotesAvaliacao.length > 0) {
          const { count } = await supabase
            .from("atendimentos")
            .select("id", { count: "exact", head: true })
            .in("paciente_pacote_id", idsPacotesAvaliacao)
            .eq("status", "realizado")
            .gte("data_inicio", inicioPeriodo)
            .lte("data_inicio", fimPeriodo);
          
          qtdAvaliacoes = count ?? 0;
        }
        setAvaliacoes(qtdAvaliacoes);
        setNovosTratamentos(novosTratamentosTotal);
        setNovosTratamentosManual(manualCount);
        setAltas(altasCount);
        setTopAltasProfissionais(topAltas);
        setTopProfissionais(topProf);
        setTopServicos(topServ);
        setMedicosCadastrados(medCount ?? 0);
        setMedicosVisitados(medVisRecentes);
        setPacotesAtivos((pacotesData ?? []).length);
        setAlertasEstoque(alertas);
        setDadosGraficoLinha(porDiaDetalhado);

      } catch (err) {
        console.error("Erro ao carregar dashboard:", err);
      } finally {
        setLoading(false);
      }
    }
    carregarDashboard();
  }, [user, isSecretaria, isAdmin, isFisio, filtroPeriodo, dataInicio, dataFim, periodo]);

  const dadosGraficoMensal = useMemo(() => {
    const dias: Record<string, number> = {};
    // Curva do dia = agenda viva: fora remarcado (duplicata histórica) e cancelado.
    atendimentosPeriodo.filter(at => at.status !== "remarcado" && at.status !== "cancelado").forEach(at => {
      const dia = format(new Date(at.data_inicio), "dd/MMM", { locale: ptBR });
      dias[dia] = (dias[dia] || 0) + 1;
    });
    return Object.entries(dias).map(([dia, total]) => ({ dia, Atendimentos: total }));
  }, [atendimentosPeriodo]);

  const dadosOcupacao = useMemo(() => {
    const profs: Record<string, number> = {};
    atendimentosPeriodo.filter(at => at.status !== "remarcado" && at.status !== "cancelado").forEach(at => {
      const nome = at.profissional?.nome?.split(" ")[0] || "Sem Profissional";
      profs[nome] = (profs[nome] || 0) + 1;
    });
    return Object.entries(profs).map(([name, Atendimentos]) => ({ name, Atendimentos }));
  }, [atendimentosPeriodo]);

    const processarFalta = async (id: string, decisao: "cobrada" | "abonada") => {
    try {
      if (decisao === "abonada") {
        // Abonar: só muda o status para falta_abonada
        const { error } = await supabase
          .from("atendimentos")
          .update({ status: "falta_abonada" })
          .eq("id", id);
        if (error) throw error;
        toast.success("Falta abonada!");
      } else {
        // Cobrar: chama a RPC que consome sessão + gera repasse
        const { error } = await supabase.rpc("cobrar_falta", {
          atendimento_id: id,
        });
        if (error) throw error;
        toast.success("Falta cobrada! Repasse gerado.");
      }
      setFaltasPendentes(prev => prev.filter(f => f.id !== id));
    } catch (err: any) {
      toast.error("Erro: " + err.message);
    }
  };
  if (isSecretaria && !isAdmin) return <DashboardSecretaria nomeUsuario={nome} />;
  if (isFisio && !isAdmin && !isSecretaria) return <DashboardFisio />;

  if (loading) return <div className="p-10 text-center text-muted-foreground animate-pulse">A carregar o Painel de Gestão...</div>;

  const totalRealizados = atendimentosPeriodo.filter(a => a.status === "realizado").length;
  const totalFaltas = atendimentosPeriodo.filter(a => a.status === "faltou" || a.status === "falta_abonada").length;
  const totalCancelados = atendimentosPeriodo.filter(a => a.status === "cancelado").length;
  const totalConcluidos = totalRealizados + totalFaltas + totalCancelados;
  // Volume = agenda viva do período, fora remarcado (duplicata histórica) e cancelado.
  const volumeAgenda = atendimentosPeriodo.filter(a => a.status !== "remarcado" && a.status !== "cancelado").length;

  const taxaRealizacao = totalConcluidos > 0 
    ? Math.round((totalRealizados / totalConcluidos) * 100) 
    : 0;

  const totalAgendados = atendimentosPeriodo.filter(a => a.status === "agendado").length;
  const percentualHoje = atendPrevistosHoje > 0 ? Math.round((atendRealizadosHoje / atendPrevistosHoje) * 100) : 0;

  return (
    <div className="space-y-6 p-2 pb-10 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-800">Diretoria 🎄</h1>
          <p className="text-xs text-muted-foreground font-medium">Bem-vindo(a), {nome}. Este é o seu raio-X da clínica.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate("/agenda")} className="shadow-sm"><Calendar className="w-4 h-4 mr-2"/> Agenda</Button>
          <Button variant="default" size="sm" onClick={() => navigate("/pacientes")} className="shadow-sm bg-slate-800"><Users className="w-4 h-4 mr-2"/> Pacientes</Button>
        </div>
      </div>

      <Card className="p-3 border shadow-sm">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 shrink-0">
            <Filter className="w-3.5 h-3.5" />
            <span className="uppercase tracking-wider">Período:</span>
          </div>

          <div className="flex gap-1 bg-slate-100 p-1 rounded-lg flex-wrap">
            <Button size="sm" variant={filtroPeriodo === "dia" ? "default" : "ghost"} onClick={() => setFiltroPeriodo("dia")} className="h-8 text-xs">Hoje</Button>
            <Button size="sm" variant={filtroPeriodo === "semana" ? "default" : "ghost"} onClick={() => setFiltroPeriodo("semana")} className="h-8 text-xs">Esta Semana</Button>
            <Button size="sm" variant={filtroPeriodo === "mes" ? "default" : "ghost"} onClick={() => setFiltroPeriodo("mes")} className="h-8 text-xs">Este Mês</Button>
            <Button size="sm" variant={filtroPeriodo === "personalizado" ? "default" : "ghost"} onClick={() => setFiltroPeriodo("personalizado")} className="h-8 text-xs">Personalizado</Button>
          </div>

          {filtroPeriodo === "personalizado" && (
            <div className="flex items-center gap-2 bg-background p-1 rounded-md border">
              <Input type="date" value={dataInicio} onChange={(e) => setDataInicio(e.target.value)} className="h-8 border-none focus-visible:ring-0 w-[130px] text-xs" />
              <span className="text-[10px] text-muted-foreground font-medium">até</span>
              <Input type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} className="h-8 border-none focus-visible:ring-0 w-[130px] text-xs" />
            </div>
          )}

          <Badge variant="outline" className="ml-auto text-[10px] h-6">📅 {labelPeriodo}</Badge>
        </div>
      </Card>

      {/* ===== 1º ANDAR: AUDITORIA ===== */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-0 overflow-hidden shadow-sm border-t-4 border-t-rose-500 flex flex-col h-64">
          <div className="bg-rose-50/50 p-3 border-b border-rose-100 flex items-center justify-between">
            <h3 className="font-bold text-xs uppercase tracking-wider text-rose-700 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4"/> Auditoria de Faltas</h3>
            <Badge className="bg-rose-100 text-rose-700">{faltasPendentes.length}</Badge>
          </div>
          <div className="p-3 overflow-y-auto flex-1 space-y-2">
            {faltasPendentes.length === 0 ? (
              <p className="text-xs text-center text-muted-foreground mt-10">Nenhuma falta para auditar.</p>
            ) : (
              faltasPendentes.map(f => (
                <div key={f.id} className="text-xs border rounded-lg p-2.5 bg-white shadow-sm hover:border-rose-200 transition-all">
                  <div className="font-bold text-slate-800 truncate mb-1">{f.paciente?.nome}</div>
                  <div className="text-[10px] text-muted-foreground mb-2 flex justify-between">
                    <span>{format(new Date(f.data_inicio), "dd/MM 'às' HH:mm")}</span>
                    <span className="uppercase text-slate-500">{f.profissional?.nome?.split(" ")[0]}</span>
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="outline" className="h-7 text-[10px] flex-1 border-emerald-200 text-emerald-700 hover:bg-emerald-50" onClick={() => processarFalta(f.id, "abonada")}><CheckCircle className="w-3 h-3 mr-1"/> Abonar</Button>
                    <Button size="sm" variant="outline" className="h-7 text-[10px] flex-1 border-rose-200 text-rose-700 hover:bg-rose-50" onClick={() => processarFalta(f.id, "cobrada")}><XCircle className="w-3 h-3 mr-1"/> Cobrar</Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="p-0 overflow-hidden shadow-sm border-t-4 border-t-blue-500 flex flex-col h-64">
          <div className="bg-blue-50/50 p-3 border-b border-blue-100 flex items-center justify-between">
            <h3 className="font-bold text-xs uppercase tracking-wider text-blue-700 flex items-center gap-1.5"><Stethoscope className="w-4 h-4"/> Renovar Guias</h3>
            <Badge className="bg-blue-100 text-blue-700">{guiasRenovar.length}</Badge>
          </div>
          <div className="p-4 flex-1 flex flex-col justify-between">
            {guiasRenovar.length === 0 ? (
              <p className="text-xs text-center text-muted-foreground mt-10">Nenhum convênio a expirar.</p>
            ) : (
              <>
                <div className="space-y-3">
                  {(() => {
                    const criticas = guiasRenovar.filter((g: any) => g.sessoes_restantes === 0).length;
                    const atencao = guiasRenovar.filter((g: any) => g.sessoes_restantes === 1).length;
                    const alerta = guiasRenovar.filter((g: any) => g.sessoes_restantes === 2).length;
                    return (
                      <>
                        {criticas > 0 && (
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-rose-700 font-medium">🔴 Críticas (0 sessões)</span>
                            <span className="font-bold text-rose-700">{criticas}</span>
                          </div>
                        )}
                        {atencao > 0 && (
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-orange-700 font-medium">🟠 Atenção (1 sessão)</span>
                            <span className="font-bold text-orange-700">{atencao}</span>
                          </div>
                        )}
                        {alerta > 0 && (
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-amber-700 font-medium">🟡 Alerta (2 sessões)</span>
                            <span className="font-bold text-amber-700">{alerta}</span>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
                <Button
                  size="sm"
                  className="w-full mt-4 bg-blue-600 hover:bg-blue-700 text-xs h-9"
                  onClick={() => navigate("/financeiro/autorizacoes")}
                >
                  Ver todas as autorizações →
                </Button>
              </>
            )}
          </div>
        </Card>

        <Card className="p-0 overflow-hidden shadow-sm border-t-4 border-t-amber-500 flex flex-col h-64">
          <div className="bg-amber-50/50 p-3 border-b border-amber-100 flex items-center justify-between">
            <h3 className="font-bold text-xs uppercase tracking-wider text-amber-700 flex items-center gap-1.5"><Clock className="w-4 h-4"/> Evoluções Pendentes</h3>
            <Badge className="bg-amber-100 text-amber-700">{totalEvolucoesPendentes}</Badge>
          </div>
          <div className="p-4 flex-1 flex flex-col justify-between">
            {evolucoesPorProfissional.length === 0 ? (
              <p className="text-xs text-center text-muted-foreground mt-10">Evoluções em dia! 🎉</p>
            ) : (
              <>
                <div className="space-y-2">
                  {evolucoesPorProfissional.slice(0, 4).map(p => (
                    <div key={p.id} className="flex items-center justify-between">
                      <span className="flex items-center gap-2 text-xs">
                        <span
                          className="inline-block w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: p.cor || "#94a3b8" }}
                        />
                        <span className="font-medium text-slate-700">{p.nome.split(" ")[0]}</span>
                      </span>
                      <span className="font-bold text-amber-700 text-sm">{p.count}</span>
                    </div>
                  ))}
                </div>
                <Button
                  size="sm"
                  className="w-full mt-4 bg-amber-600 hover:bg-amber-700 text-xs h-9"
                  onClick={() => navigate("/evolucoes-pendentes")}
                >
                  Ver todas ({totalEvolucoesPendentes}) →
                </Button>
              </>
            )}
          </div>
        </Card>
      </div>

      {/* ===== 2º ANDAR: KPIs ===== */}
      <h2 className="text-lg font-bold text-slate-800 mt-8 mb-2 border-b pb-2 flex items-center gap-2">
        <TrendingUp className="w-5 h-5 text-indigo-600"/> Indicadores de Desempenho — {labelPeriodo}
      </h2>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KPI icon={Calendar} label="Atend. previstos hoje" value={atendPrevistosHoje} />
        <KPI icon={CheckCircle} label="Realizados hoje" value={`${atendRealizadosHoje} (${percentualHoje}%)`} />
        <KPI icon={TrendingUp} label="Volume de Agenda" value={volumeAgenda} />
        <KPI icon={Users} label="Pacientes ativos" value={pacAtivos} />
        <KPI icon={DollarSign} label="Faturamento" value={`R$ ${faturamento.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`} />
        <KPI icon={FileText} label="Avaliações" value={avaliacoes} />
        <KPI icon={TrendingUp} label="Novos tratamentos" value={novosTratamentos} />
        <KPI icon={Award} label="Altas fisioterapêuticas" value={altas} />
        <KPI icon={Activity} label="Repasses pagos" value={`R$ ${repassesPg.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`} />
      </div>

      {novosTratamentosManual > 0 && (
        <div className="text-xs text-muted-foreground text-center -mt-1">
          * {novosTratamentosManual} pacientes de plano com início manual
        </div>
      )}

      <Card className="p-4 space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Taxa de realização (Sessões passadas) — {labelPeriodo}</span>
          <span className="font-bold">{taxaRealizacao}%</span>
        </div>
        <Progress value={taxaRealizacao} className="h-3" />
        <div className="flex gap-4 text-xs text-muted-foreground flex-wrap">
          <span className="flex items-center gap-1"><CheckCircle className="w-3 h-3 text-primary" /> {totalRealizados} realizados</span>
          <span className="flex items-center gap-1"><XCircle className="w-3 h-3 text-amber-500" /> {totalFaltas} faltas</span>
          <span className="flex items-center gap-1"><XCircle className="w-3 h-3 text-destructive" /> {totalCancelados} cancelados</span>
        </div>
      </Card>

      {/* ===== 3º ANDAR: GRÁFICOS ===== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-4 shadow-sm">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-4 text-center">Realizados, faltas, cancelados e remarcados — {labelPeriodo}</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dadosGraficoLinha}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="dia" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                <ChartTooltip contentStyle={{ borderRadius: '8px', fontSize: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                <Legend />
                <Line type="monotone" dataKey="faltas" stroke="#f59e0b" strokeWidth={2.5} dot={{ r: 3 }} name="Faltas" />
                <Line type="monotone" dataKey="realizados" stroke="#4f46e5" strokeWidth={2.5} dot={{ r: 3 }} name="Realizados" />
                <Line type="monotone" dataKey="cancelados" stroke="#ef4444" strokeWidth={2.5} dot={{ r: 3 }} name="Cancelados" />
                <Line type="monotone" dataKey="remarcados" stroke="#f97316" strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3 }} name="Remarcados (antigos)" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4 shadow-sm">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-4 text-center">Curva de Atendimentos (Total do Dia) — {labelPeriodo}</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dadosGraficoMensal}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="dia" tick={{fontSize: 10}} tickLine={false} axisLine={false} />
                <YAxis tick={{fontSize: 10}} tickLine={false} axisLine={false} />
                <ChartTooltip contentStyle={{ borderRadius: '8px', fontSize: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                <Line type="monotone" dataKey="Atendimentos" stroke="#4f46e5" strokeWidth={3} dot={{r: 4, strokeWidth: 2}} activeDot={{r: 6}} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4 shadow-sm flex flex-col justify-center items-center">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 text-center w-full">Sessões realizadas por plano — {labelPeriodo}</h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={distribuicaoConvenios} innerRadius={60} outerRadius={85} paddingAngle={3} dataKey="value">
                  {distribuicaoConvenios.map((entry, index) => <Cell key={`cell-${index}`} fill={CORES_PIZZA[index % CORES_PIZZA.length]} />)}
                </Pie>
                <ChartTooltip contentStyle={{ fontSize: '12px', borderRadius: '8px' }} />
                <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4 shadow-sm flex flex-col justify-center items-center">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 text-center w-full">Ocupação por Profissional — {labelPeriodo}</h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dadosOcupacao} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{fontSize: 10}} tickLine={false} axisLine={false} />
                <YAxis tick={{fontSize: 10}} tickLine={false} axisLine={false} />
                <ChartTooltip cursor={{fill: '#f8fafc'}} contentStyle={{ fontSize: '12px', borderRadius: '8px' }} />
                <Bar dataKey="Atendimentos" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* ===== 4º ANDAR: RANKINGS ===== */}
      <Card className="p-4 space-y-2">
        <h2 className="font-semibold text-sm">Repasses do período — {labelPeriodo}</h2>
        <div className="grid grid-cols-2 gap-3">
          <div className="text-center">
            <div className="text-lg font-bold text-amber-500">R$ {repassesPend.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
            <div className="text-xs text-muted-foreground">Pendentes</div>
          </div>
          <div className="text-center">
            <div className="text-lg font-bold text-primary">R$ {repassesPg.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
            <div className="text-xs text-muted-foreground">Pagos</div>
          </div>
        </div>
      </Card>

      {topAltasProfissionais.length > 0 && (
        <Card className="p-4 space-y-2 border-l-4 border-l-purple-500">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Award className="w-4 h-4 text-purple-600" />
            Ranking de Altas Fisioterapêuticas — {labelPeriodo}
          </h2>
          <div className="space-y-1.5 mt-2">
            {topAltasProfissionais.map((p, i) => {
              const medalhas = ["🥇", "🥈", "🥉"];
              const prefixo = i < 3 ? medalhas[i] : `${i + 1}.`;
              return (
                <div key={p.nome} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2">
                    <span className="w-6 text-center">{prefixo}</span>
                    <span>{p.nome}</span>
                  </span>
                  <span className="font-semibold text-purple-600">
                    {p.count} {p.count === 1 ? "alta" : "altas"}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {topProfissionais.length > 0 && (
          <Card className="p-4 space-y-2">
            <h2 className="font-semibold text-sm">Top Profissionais — {labelPeriodo}</h2>
            {topProfissionais.map((p, i) => (
              <div key={p.nome} className="flex items-center justify-between text-sm">
                <span>{i + 1}. {p.nome}</span>
                <span className="font-semibold text-primary">{p.count}</span>
              </div>
            ))}
          </Card>
        )}
        {topServicos.length > 0 && (
          <Card className="p-4 space-y-2">
            <h2 className="font-semibold text-sm">Top Serviços — {labelPeriodo}</h2>
            {topServicos.map((s, i) => (
              <div key={s.nome} className="flex items-center justify-between text-sm">
                <span>{i + 1}. {s.nome}</span>
                <span className="font-semibold text-primary">{s.count}</span>
              </div>
            ))}
          </Card>
        )}
      </div>

      <Card className="p-4 space-y-2">
        <h2 className="font-semibold text-sm">Resumo geral</h2>
        <div className="grid grid-cols-2 gap-y-2 text-sm">
          <span className="text-muted-foreground">Total pacientes</span><span className="font-medium text-right">{totalPac}</span>
          <span className="text-muted-foreground">Profissionais ativos</span><span className="font-medium text-right">{totalProf}</span>
          <span className="text-muted-foreground">Médicos cadastrados</span><span className="font-medium text-right">{medicosCadastrados}</span>
          <span className="text-muted-foreground">Médicos visitados (30d)</span><span className="font-medium text-right">{medicosVisitados}</span>
          <span className="text-muted-foreground">Pacotes ativos</span><span className="font-medium text-right">{pacotesAtivos}</span>
          <span className="text-muted-foreground">Alertas de estoque</span><span className="font-medium text-right text-destructive">{alertasEstoque}</span>
        </div>
      </Card>
    </div>
  );
}

function KPI({ icon: Icon, label, value }: { icon: any; label: string; value: string | number }) {
  return (
    <Card className="p-4 shadow-card">
      <div className="flex items-center gap-2 mb-1">
        <Icon className="w-4 h-4 text-primary" />
        <span className="text-xs text-muted-foreground">{label}</span>
      </div>
      <div className="text-2xl font-bold text-foreground">{value}</div>
    </Card>
  );
}
