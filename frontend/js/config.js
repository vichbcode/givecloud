// ═══════════════════════════════════════════════════════════════
// GiveCloud — configuration front
// API_BASE : URL de l'API GiveCloud.
//   - '' (vide) = même origine → recommandé : server.js sert le front
//     ET l'API depuis le même serveur (cookies SameSite=Strict garantis).
//     C'est le cas normal quand le tunnel Cloudflare pointe sur le serveur.
//   - Si le front est servi séparément (autre machine, autre port…),
//     mets ici l'URL complète de l'API, ex. :
//     'https://givecloud.tunnel.example'
//     et pense à autoriser cette origine côté serveur (ALLOWED_ORIGIN)
//     ainsi que dans la CSP des pages HTML (connect-src).
window.GIVECLOUD_CONFIG = {
  API_BASE: ''
};
