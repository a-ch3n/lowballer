import { z } from "zod";

/* zod schemas for the AI JSON the server relies on. Deliberately loose
   (passthrough) — they check the fields code reads, so a model that adds
   extra keys still passes. The vehicle analysis keeps its own stricter
   hand-written validator (lib/vehicleAnalysis.js). */

const num = z.union([z.number(), z.string()]).nullable().optional();

export const extractFields = z.record(z.string(), z.unknown());

const comp = z.object({ price: num, title: z.string().optional(), url: z.string().optional() }).passthrough();

export const itemResearch = z
  .object({
    comps: z.array(comp).optional(),
  })
  .passthrough();

export const salvageResearch = z
  .object({
    comps: z.array(comp).optional(),
    repairs: z.object({ items: z.array(z.unknown()).optional() }).passthrough().optional(),
  })
  .passthrough();

export const anyObject = z.object({}).passthrough();
