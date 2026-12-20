// Registo de estratégias do laboratório. Cada hipótese nova entra aqui com id próprio e fica registada
// ANTES de ser corrida (hipótese numa frase + critérios de sucesso no README / registo de experiências).
import type { Strategy } from '../core.ts';
import { legacy } from './legacy.ts';

export const STRATEGIES: Record<string, () => Strategy> = {
  'legacy-balanced': () => legacy('balanced'),
  'legacy-strict': () => legacy('strict'),
  'legacy-loose': () => legacy('loose'),
};
