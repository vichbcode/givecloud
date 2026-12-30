-- ═══════════════════════════════════════════════════════════════
-- GiveCloud — schéma de base de données (SQLite local, fichier)
-- ═══════════════════════════════════════════════════════════════
-- Plus aucun service externe : la base est un simple fichier SQLite
-- posé par le serveur sur le disque local (BASE_DONNEES).
-- Le serveur applique ce schéma automatiquement au démarrage
-- (CREATE TABLE IF NOT EXISTS → il ne casse rien).
--
-- Les identifiants sont des chaînes "rec" + hexadécimal. Les
-- horodatages sont en ISO-8601 (UTC).
-- ═══════════════════════════════════════════════════════════════

-- Comptes utilisateurs -------------------------------------------------
-- Ce serveur est mono-compte : la ligne est créée au premier
-- démarrage avec l'identifiant et le mot de passe de l'administrateur.
-- "username" = identifiant de connexion (insensible à la casse).
-- "email"    = facultatif (aucun e-mail n'est envoyé : pas de reset
--               de mot de passe par e-mail).
-- "quota_mo" = quota en Mo ; 0 = capacité réelle du disque de stockage.
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,           -- identifiant de connexion
  email         TEXT,                           -- facultatif
  password_hash TEXT NOT NULL,                  -- PBKDF2-SHA256 (base64)
  salt          TEXT NOT NULL,                  -- sel unique (base64)
  iterations    INTEGER NOT NULL,               -- itérations PBKDF2
  quota_mo      INTEGER NOT NULL DEFAULT 0,     -- 0 = tout l'espace du disque
  apparence     TEXT,                           -- design personnalisé (JSON)
  role          TEXT NOT NULL DEFAULT 'admin',  -- admin | lecteur
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_username ON users (username);

-- Fichiers et dossiers -------------------------------------------------
-- Un dossier est une ligne dont "type" = 'application/x-givecloud-dossier'
-- et dont cle_stockage est NULL. Un vrai fichier a une cle_stockage
-- = "<userId>/<fileId>" (chemin relatif dans STOCKAGE_RACINE).
CREATE TABLE IF NOT EXISTS files (
  id           TEXT PRIMARY KEY,
  owner_id     TEXT NOT NULL,                   -- proprietaire (users.id)
  nom          TEXT NOT NULL,
  chemin       TEXT NOT NULL DEFAULT '/',       -- dossier parent
  taille       INTEGER NOT NULL DEFAULT 0,      -- octets
  type         TEXT NOT NULL,                   -- type MIME
  cle_stockage TEXT,                            -- NULL pour un dossier
  supprime_le  TEXT,                            -- NULL = actif ; sinon corbeille
  cree_le      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_owner        ON files (owner_id);
CREATE INDEX IF NOT EXISTS idx_files_owner_chemin ON files (owner_id, chemin);
CREATE INDEX IF NOT EXISTS idx_files_owner_key    ON files (owner_id, cle_stockage);

-- Envois en cours ------------------------------------------------------
-- Session d'upload : le fichier transite par STOCKAGE_RACINE/temp puis
-- est renommé à sa place définitive quand l'envoi est complet.
-- (Redémarrage du serveur sans perte : la session est en base.)
CREATE TABLE IF NOT EXISTS uploads (
  id         TEXT PRIMARY KEY,
  token      TEXT NOT NULL UNIQUE,               -- jeton d'envoi (48 hex)
  owner_id   TEXT NOT NULL,
  file_id    TEXT NOT NULL,                      -- identifiant du futur fichier
  cle        TEXT NOT NULL,                      -- "<ownerId>/<fileId>"
  nom        TEXT NOT NULL,                      -- nom d'origine (assaini)
  chemin     TEXT NOT NULL DEFAULT '/',          -- dossier de destination
  type       TEXT NOT NULL,                      -- type MIME
  taille     INTEGER NOT NULL DEFAULT 0,         -- octets déjà reçus
  total      INTEGER NOT NULL DEFAULT 0,         -- taille totale annoncée
  etat       TEXT NOT NULL DEFAULT 'en_cours',    -- en_cours | termine
  cree_le    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_uploads_owner ON uploads (owner_id);
CREATE INDEX IF NOT EXISTS idx_uploads_cree  ON uploads (cree_le);

-- Sessions actives ----------------------------------------------------
-- Le cookie contient un JWT signé, MAIS la session est aussi notée ici :
-- c'est elle qui permet de RÉVOQUER une session (déconnexion, changement
-- de mot de passe). Un JWT volé reste inutilisable si la ligne a disparu.
CREATE TABLE IF NOT EXISTS sessions (
  id        TEXT PRIMARY KEY,                   -- identifiant de session (jti)
  user_id   TEXT NOT NULL,                      -- propriétaire (users.id)
  expire_le TEXT NOT NULL,                      -- fin de validité (ISO-8601)
  cree_le   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user   ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expire ON sessions (expire_le);

-- Liens de partage -----------------------------------------------------
CREATE TABLE IF NOT EXISTS shares (
  id        TEXT PRIMARY KEY,
  token     TEXT NOT NULL UNIQUE,              -- 48 caractères hex
  file_id   TEXT NOT NULL,                     -- fichier ou dossier partagé (files.id)
  expire_le TEXT,                              -- NULL = sans expiration
  revoque   INTEGER NOT NULL DEFAULT 0,        -- 0/1
  modifiable INTEGER NOT NULL DEFAULT 0,       -- 0/1 : le destinataire peut modifier
  cree_le   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shares_token ON shares (token);
CREATE INDEX IF NOT EXISTS idx_shares_file  ON shares (file_id);
