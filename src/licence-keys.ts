// Clés publiques qui signent les licences. La clé d'essai ne vaut qu'en développement : sa clé
// privée est sur le poste du développeur (../tempest-licence), servie par vite.config.ts. La clé de
// production sera celle de la fonction Cloudflare qui vérifie les abonnés Patreon.

const TRIAL_KEY: JsonWebKey = { kty: "EC", crv: "P-256", x: "tNkrOuIsXKC_9lWIx-2jG2Tt_oW0J5Mjk_8GYCzxH5w", y: "xieuzzua088Hhpi3wy_csgOjJSMqj0ApslvehgrQG6Q" };

/** Clé de la fonction Cloudflare (sa clé privée : secret LICENCE_PRIVATE_KEY, jamais dans le dépôt). */
const PRODUCTION_KEYS: JsonWebKey[] = [{ kty: "EC", crv: "P-256", x: "947Ryv_Mk2wtaqZ6ARoRCwurfmsJOIjpdHHclMd8uNw", y: "weTr5RXyjJ4J6FFR21fHJt1hWbqLRZuScRvhgVQh5HQ" }];

export const LICENCE_KEYS: JsonWebKey[] = import.meta.env.DEV ? [TRIAL_KEY, ...PRODUCTION_KEYS] : PRODUCTION_KEYS;
