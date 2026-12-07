import { useEffect, useState } from "react";
import { CalendarDays, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

interface SessoesRealizadasProps {
  pacientePacoteId: string;
}

export function SessoesRealizadas({ pacientePacoteId }: SessoesRealizadasProps) {
  const [datas, setDatas] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDatas = async () => {
      const { data, error } = await supabase
        .from("atendimentos")
        .select("data_inicio")
        .eq("paciente_pacote_id", pacientePacoteId)
        .eq("status", "realizado")
        .order("data_inicio", { ascending: true });

      if (error) {
        console.error("Erro ao buscar datas:", error);
      } else if (data) {
        const datasFormatadas = data.map((item) =>
          format(new Date(item.data_inicio), "dd/MM", { locale: ptBR })
        );
        setDatas(datasFormatadas);
      }
      setLoading(false);
    };

    if (pacientePacoteId) fetchDatas();
  }, [pacientePacoteId]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-slate-400 mt-2">
        <Loader2 className="w-3 h-3 animate-spin" /> Buscando datas...
      </div>
    );
  }

  if (datas.length === 0) {
    return (
      <p className="text-[11px] text-slate-400 mt-2 italic">
        Nenhuma sessão realizada ainda.
      </p>
    );
  }

  return (
    <div className="mt-2">
      <p className="text-[11px] font-medium text-slate-500 mb-1 flex items-center gap-1">
        <CalendarDays className="w-3 h-3" /> Datas dos atendimentos:
      </p>
      <div className="flex flex-wrap gap-1">
        {datas.map((data, index) => (
          <span
            key={index}
            className="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded border border-blue-100 font-medium"
          >
            {data}
          </span>
        ))}
      </div>
    </div>
  );
}
