// Cloudflare Pages : /patreon/retour, où Patreon renvoie le MJ (voir src/server/patreon.ts).
import { callback, type Env } from "../../src/server/patreon";

export const onRequestGet = ({ request, env }: { request: Request; env: Env }) => callback(request, env);
