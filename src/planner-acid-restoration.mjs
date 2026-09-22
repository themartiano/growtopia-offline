import { planPlannerRestoration } from './planner-restoration.mjs';
export const planPlannerAcidRestoration = (saved, imported, substitutions) =>
  planPlannerRestoration(saved, imported, substitutions, [726]);
