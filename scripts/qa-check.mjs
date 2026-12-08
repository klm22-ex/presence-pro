import fs from "node:fs";
import path from "node:path";

const fail = [];
const read = (file) => {
  try { return fs.readFileSync(file, "utf8"); }
  catch { fail.push(`Fichier introuvable : ${file}`); return ""; }
};
const html = read("index.html");
const app = read("js/app.js");
const sw = read("service-worker.js");
const config = read("js/supabase-config.js");
const manifestText = read("manifest.webmanifest");

const assert = (condition, message) => { if (!condition) fail.push(message); };

// HTML identifiers must be unique.
const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]);
const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
assert(duplicates.length === 0, `Identifiants HTML dupliqués : ${[...new Set(duplicates)].join(", ")}`);

// Every local asset referenced by the HTML must exist in the published root.
for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
  const raw = match[1];
  if (/^(?:https?:|#|data:|mailto:|tel:|javascript:)/i.test(raw)) continue;
  const localPath = decodeURIComponent(raw.split("?")[0]);
  if (!localPath || localPath === "./" || localPath.startsWith("/")) continue;
  assert(fs.existsSync(path.resolve(localPath)), `Ressource locale absente : ${raw}`);
}

// Inline onclick handlers must reference declared global function declarations.
const inlineScripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join("\n");
const definitions = new Set(
  [...(app + "\n" + inlineScripts).matchAll(/(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1])
);
for (const match of html.matchAll(/\bonclick\s*=\s*["']([^"']+)["']/gi)) {
  for (const call of match[1].matchAll(/(?:^|[;{]\s*)([A-Za-z_$][\w$]*)\s*\(/g)) {
    assert(definitions.has(call[1]), `Gestionnaire inline sans fonction : ${call[1]}`);
  }
}

// PWA manifest and cache version must stay coherent with the HTML.
let manifest;
try { manifest = JSON.parse(manifestText); }
catch { fail.push("manifest.webmanifest n'est pas un JSON valide."); }
assert(manifest?.name === "PrésencePro RDC", "Nom PWA inattendu ou manifest invalide.");
const appSrc = html.match(/<script\b[^>]*src=["']([^"']*js\/app\.js[^"']*)["']/i)?.[1];
assert(Boolean(appSrc), "Script principal js/app.js absent de index.html.");
assert(Boolean(appSrc && sw.includes(appSrc)), "La version de js/app.js dans le service worker ne correspond pas à index.html.");

assert(!/(?:key|secret)\s*:\s*["'][^"']*(?:service_role|sb_secret_)/i.test(config), "Une clé Supabase privilégiée semble exposée dans le navigateur.");
assert(/sb_publishable_/.test(config), "Clé Supabase publishable absente.");

// QR rotation contract and server RPC must remain wired.
assert(html.includes('id="agentChatForm"') && html.includes('id="adminChatForm"'), "Formulaires de messagerie agent et administration absents.");
assert(app.includes("submitAgentChatMessage") && app.includes("submitAdminChatMessage"), "Fonctions d'envoi de messages absentes.");
assert(app.includes("employee_admin_messages") && app.includes("employee_admin_conversations"), "Tables de messagerie non reliées à l'application.");
assert(app.includes("ppSubscribeChat"), "Abonnement Realtime de la messagerie absent.");
assert(app.indexOf("if(ppChatSubscriptionKey!=='admin-org')ppSubscribeChat('admin',null);") < app.indexOf("if(!conversations?.length)"), "L'administration ne s'abonne pas au Realtime lorsqu'aucune conversation n'existe encore.");
const employeeLoginBlock = app.match(/async function employeeLoginFromApp\(\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
const employeeCreateBlock = app.match(/async function employeeCreateFromApp\(\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
assert(employeeLoginBlock.includes("loadAgentChat()"), "La messagerie n'est pas chargée après connexion de l'agent.");
assert(employeeCreateBlock.includes("loadAgentChat()"), "La messagerie n'est pas chargée après création du compte agent.");
assert(app.includes("ppScheduleCompanyQrRefresh"), "Planificateur de renouvellement automatique du QR absent.");
assert(app.includes("get_daily_company_qr"), "Appel RPC du QR quotidien absent.");
assert(/50_?000|50000/.test(app), "Délai de renouvellement automatique de 50 secondes introuvable.");
assert(/60 seconds|60 secondes|interval '60 seconds'/.test(html + app + sw) || app.includes("rotation_seconds"), "Contrat d'expiration du QR non documenté côté application.");


assert(html.includes('id="matrixIntro"') && html.includes('id="matrixCanvas"'), "Écran d'introduction Matrix absent.");
assert(app.includes("function ppRunMatrixIntro") && app.includes("pp_matrix_intro_seen"), "Animation Matrix ou mémorisation de session absente.");
assert(app.includes("prefers-reduced-motion"), "Respect des préférences de réduction des animations absent.");

if (fail.length) {
  console.error("ÉCHEC DES CONTRÔLES STATIQUES");
  for (const item of fail) console.error(" - " + item);
  process.exitCode = 1;
} else {
  console.log("Contrôles statiques PrésencePro : OK");
  console.log(` - ${ids.length} identifiants HTML uniques`);
  console.log(" - ressources locales présentes");
  console.log(` - ${[...html.matchAll(/\bonclick\s*=/gi)].length} gestionnaires inline reliés`);
  console.log(" - manifeste PWA et version du cache cohérents");
  console.log(" - configuration Supabase sans clé privilégiée");
  console.log(" - renouvellement automatique du QR présent");
  console.log(" - messagerie chargée après connexion et création du compte agent");
}
