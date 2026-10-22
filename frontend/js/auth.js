// ═══════════════════════════════════════════════════════════════
// GiveCloud — page de connexion (compte unique)
// Le jeton de session vit UNIQUEMENT dans un cookie HttpOnly posé
// par l'API. Ce script ne stocke aucun secret côté navigateur.
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';

  const API = (window.GIVECLOUD_CONFIG && window.GIVECLOUD_CONFIG.API_BASE) || '';

  const form = document.getElementById('formulaire');
  const inputIdent = document.getElementById('email');
  const inputMdp = document.getElementById('motdepasse');
  const btnSoumettre = document.getElementById('btn-soumettre');
  const msgErreur = document.getElementById('message-erreur');
  const msgInfo = document.getElementById('message-info');

  function montrerErreur(texte) {
    msgErreur.textContent = texte;
    msgErreur.classList.add('visible');
    msgInfo.classList.remove('visible');
  }

  function montrerInfo(texte) {
    msgInfo.textContent = texte;
    msgInfo.classList.add('visible');
    msgErreur.classList.remove('visible');
  }

  function cacherMessages() {
    msgErreur.classList.remove('visible');
    msgInfo.classList.remove('visible');
  }

  // Déjà connecté ? On redirige vers l'app.
  fetch(API + '/api/auth/me', { credentials: 'same-origin' })
    .then(function (r) { if (r.ok) window.location.replace('app.html'); })
    .catch(function () { /* hors ligne ou API absente : on reste sur la page */ });

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    cacherMessages();

    const identifiant = inputIdent.value.trim();
    const motDePasse = inputMdp.value;

    if (!identifiant) {
      montrerErreur('Renseigne ton identifiant.');
      inputIdent.focus();
      return;
    }
    if (!motDePasse) {
      montrerErreur('Renseigne ton mot de passe.');
      inputMdp.focus();
      return;
    }

    btnSoumettre.disabled = true;
    btnSoumettre.textContent = 'Connexion…';

    try {
      const reponse = await fetch(API + '/api/auth/login', {
        method: 'POST',
        // same-origin : le cookie est envoyé automatiquement si on est sur l'API.
        // Si front et API sont sur des domaines différents : 'include'.
        credentials: API ? 'include' : 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifiant: identifiant, motDePasse: motDePasse })
      });
      const data = await reponse.json().catch(function () { return {}; });

      if (!reponse.ok) {
        // Message générique renvoyé par le serveur (pas de fuite d'info).
        montrerErreur(data.error || 'Une erreur est survenue. Réessaie.');
        btnSoumettre.disabled = false;
        btnSoumettre.textContent = 'Se connecter';
        return;
      }

      // L'API a posé le cookie HttpOnly : on n'a rien à stocker ici.
      if (window.GC_toast) {
        window.GC_toast('Connexion réussie.', 'succes');
      }
      window.location.href = 'app.html';
    } catch (err) {
      montrerErreur('Impossible de contacter le serveur. Réessaie plus tard.');
      btnSoumettre.disabled = false;
      btnSoumettre.textContent = 'Se connecter';
    }
  });
})();
