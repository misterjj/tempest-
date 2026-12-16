// Cloudflare Pages : /patreon/connexion part vers Patreon (voir src/server/patreon.ts).
import { connect, type Env } from "../../src/server/patreon";

export const onRequestGet = ({ request, env }: { request: Request; env: Env }) => connect(request, env);
