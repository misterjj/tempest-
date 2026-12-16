// Cloudflare Pages : /patreon/ticket/<id>, le panneau vient chercher sa licence (voir src/server/patreon.ts).
import { pickUp, type Env } from "../../../src/server/patreon";

export const onRequestGet = ({ params, env }: { params: { id?: string | string[] }; env: Env }) => pickUp(String(params.id ?? ""), env);
