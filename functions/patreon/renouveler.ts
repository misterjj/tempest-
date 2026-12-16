// Cloudflare Pages : /patreon/renouveler, nouvelle licence sans repasser par Patreon (voir src/server/patreon.ts).
import { renew, type Env } from "../../src/server/patreon";

export const onRequest = ({ request, env }: { request: Request; env: Env }) => renew(request, env);
