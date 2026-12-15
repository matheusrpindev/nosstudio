/** Filtros da lista e do funil lidos da URL (entrada do usuário: tudo validado contra os enums). */
import { firstParam, paramId, paramOneOf, paramText, type SearchParamValue } from "@/components/ui/search-params";
import { CONTACT_SOURCES, OPPORTUNITY_STAGES, SERVICE_INTERESTS } from "@/lib/domain";
import { OPPORTUNITY_SITUATIONS, type OpportunityFilters } from "@/server/opportunities";

export function opportunityFiltersFromParams(params: Record<string, SearchParamValue>): Omit<OpportunityFilters, "page"> {
  return {
    stage: paramOneOf(OPPORTUNITY_STAGES, params.etapa),
    owner: paramId(params.responsavel),
    service: paramOneOf(SERVICE_INTERESTS, params.servico),
    source: paramOneOf(CONTACT_SOURCES, params.origem),
    situation: paramOneOf(OPPORTUNITY_SITUATIONS, params.situacao),
    client: paramId(params.cliente),
    q: paramText(params.q),
  };
}

export function opportunityFiltersToQuery(filters: Omit<OpportunityFilters, "page">, extra: Record<string, string | undefined> = {}): string {
  const query = new URLSearchParams();
  if (filters.q) query.set("q", filters.q);
  if (filters.stage) query.set("etapa", filters.stage);
  if (filters.owner) query.set("responsavel", String(filters.owner));
  if (filters.service) query.set("servico", filters.service);
  if (filters.source) query.set("origem", filters.source);
  if (filters.situation) query.set("situacao", filters.situation);
  if (filters.client) query.set("cliente", String(filters.client));
  for (const [key, value] of Object.entries(extra)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? `?${text}` : "";
}

export const isFunnelView = (value: SearchParamValue) => firstParam(value) === "funil";
