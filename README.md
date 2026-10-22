# GiveCloud — cloud personnel auto-hébergé

Tes fichiers, **sur ton disque dur**, accessibles depuis n'importe où.

- **Aucune base de données externe** : un fichier SQLite sur la machine.
- **Aucun stockage objet externe** : les octets sont écrits **directement sur le disque**.
- **Aucune dépendance npm** : uniquement Node.js ≥ 22.5 (`node:sqlite` + `node:http`).
- Un **compte unique**, un mot de passe haché (PBKDF2), sessions révocables.
- Accès distant via **Cloudflare Tunnel** (gratuit, sans ouvrir de port).

---

## 1. Ce qu'il faut

| Côté | Prérequis |
|---|---|
| Serveur | Raspberry Pi Zero 2 W / 3 / 4 (ou n'importe quelle machine Linux/Windows sous Node ≥ 22.5) |
| Stockage | Un disque dur branché (USB-SATA) → `STOCKAGE_RACINE` |
| Base | Un fichier `.db` sur le disque **local** (jamais sur le HDD en exFAT/FAT32) |
| Outside | Un nom de domaine chez Cloudflare + `cloudflared` (tunnel HTTPS) |

> **Pourquoi la base n'est pas sur le HDD ?** exFAT et FAT32 ne verrouillent pas
> correctement SQLite → risque de corruption. Le HDD ne porte que les **fichiers**.

---

## 1 bis. Quel matériel ?

Le choix retenu est le **Raspberry Pi Zero 2 W** (le moins cher, suffisant pour un
compte et un tunnel). Les alternatives sont en fin de section.

### Liste d'achat (Pi Zero 2 W)

| Article | Prix | Rôle |
|---|---|---|
| **Pi Zero 2 W** (sans headers) | 16–20 € | le serveur |
| **Hub USB 2.0 OTG alimenté** — prise **micro-USB OTG mâle** côté Pi, entrée 5 V, 3–4 ports USB-A, **bloc 5 V/3 A fourni** | 12–16 € | alimente le Pi **et** le disque, ajoute les ports USB |
| **Adaptateur USB → Ethernet RTL8153** (10/100) | 9–11 € | le réseau — *inutile si Wi-Fi* |
| **Câble/boîtier USB-SATA 2,5"** (ASM1153E ou JMS578) | 9–12 € | branche le HDD |
| **microSD 32 Go A2** (SanDisk Ultra, Samsung EVO) | 6–7 € | le système |
| **Chargeur 5 V / 3 A** + câble **USB-C → micro-USB** court et épais | 0–8 € | l'alimentation |
| **Total** | **~55–70 €** avec Ethernet · **~45–55 €** en Wi-Fi | |

Pas de boîtier obligatoire. Un petit dissipateur (3 €) est un plus, pas une nécessité.

### Les pièges à éviter

| À ne pas acheter | Pourquoi |
|---|---|
| Dongle **Ethernet + hub combiné** type Adafruit 2992 | en rupture, **Ethernet incompatible Raspberry Pi OS Bookworm**, et **non alimenté** → le disque ne démarre pas |
| Hub USB dont la prise amont est **USB-A** | il faut **micro-USB OTG mâle** pour entrer dans le port du Pi (sinon adaptateur OTG en plus) |
| Adaptateur **USB 3.0** en pensant gagner en vitesse | le Zero 2 W n'a que de l'**USB 2.0** (~35 Mo/s) ; c'est compatible mais sans gain |
| Chargeur **5 V / 1,1 A** (officiel Zero) | insuffisant avec le hub + le disque : prendre **5 V / 3 A** |
| microSD « bas de gamme » sans classe A1/A2 | écritures lentes, usure rapide, boot long |

### Câblage

```
Chargeur 5V/3A ──micro-USB──► Pi Zero 2 W [PWR]
                                     │
                                     │ micro-USB OTG
                        ┌────────────┴──────────┐
Bloc 5V/3A ──► HUB USB OTG ──┬── USB-A ──► Ethernet RTL8153 ──► box
                              └── USB-A ──► câble SATA ──► HDD 2,5"
```

**Deux alimentations, deux rôles** : le chargeur alimente le Pi, le bloc du hub
alimente les périphériques (surtout le disque). Les masses sont communes, il n'y a
pas de conflit. Certains hubs réalimentent aussi le Pi par l'OTG : dans ce cas,
laisse le port `PWR` vide plutôt que de brancher les deux.

**Budget de courant** : Pi 400 mA (sur son chargeur) + côté hub : Ethernet 200 mA +
hub 100 mA + HDD **900 mA au démarrage** ≈ **1,2 A en pointe**. Un bloc **5 V / 3 A**
sur le hub laisse une marge confortable ; avec 1 A le disque décroche au spin-up
(symptôme : il disparaît puis réapparaît dans `dmesg`).

### 512 Mo de RAM → zram obligatoire

Swap compressé en RAM, **sans écriture sur la µSD** :

```bash
sudo apt install zram-tools
sudo nano /etc/default/zramswap      # ALGO=zstd   SIZE=256
sudo systemctl restart zramswap
free -h
```

Limite aussi la mémoire de Node dans le service : `--max-old-space-size=256` (voir §2.5).

### Si le disque n'apparaît pas au premier boot

Certains ponts SATA gèrent mal l'UASP sur le Pi. Ajoute en fin de ligne de
`/boot/firmware/cmdline.txt` :

```
usb-storage.quirks=174c:55aa:u
```

(`174c:55aa` = ASMedia ; adapte l'identifiant relevé avec `lsusb`), puis `sudo reboot`.

### Alternatives

- **Raspberry Pi 3 Model B** (occasion, ~25 €) : Ethernet gigabit et 4 ports USB
  natifs, 1 Go de RAM, alim **micro-USB 5 V/2,5 A**. Un hub alimenté reste
  nécessaire pour le disque. Nettement plus simple à installer.
- **Raspberry Pi 4 Model B** (40–75 € selon la RAM) : Ethernet gigabit, USB 3.0,
  alim **USB-C**. Le plus confortable, hors budget.
- **Mini-PC d'occasion** (40–55 €) : Lenovo ThinkCentre Tiny / Dell OptiPlex —
  alimentation, boîtier, Ethernet et SATA natifs déjà inclus, ~10× plus rapide que
  le Pi. À considérer si le prix est le même.

---

## 2. Installation (sur le Pi)

### 2.1 Raspberry Pi OS

1. Télécharge **Raspberry Pi OS Lite (64-bit)** et grave-la sur la carte µSD
   avec *Raspberry Pi Imager* (Windows/macOS/Linux).
2. Dans Imager, active `SSH` + `username` + `password` + `locale fr_FR`.
3. Démarre, puis connecte-toi en SSH : `ssh <user>@<ip-du-pi>`.

### 2.2 Node.js

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node -v      # doit afficher v24.x
```

### 2.3 Le disque dur

```bash
sudo apt install -y ntfs-3g exfatprogs   # si le disque est en NTFS/exFAT
sudo mkdir -p /mnt/givecloud
sudo chown -R $USER:$USER /mnt/givecloud
# monte automatiquement au démarrage :
sudo nano /etc/fstab
#   UUID=<uuid-du-disque>  /mnt/givecloud  exfat  defaults,nofail,uid=1000,gid=1000  0  0
sudo blkid        # pour trouver l'UUID
sudo mount -a
```

Si le disque est en **ext4** (formatage recommandé sous Linux), remplace `exfat` par `ext4`
dans `/etc/fstab`.

### 2.4 Le code

```bash
git clone <ton-repo> /opt/givecloud
cd /opt/givecloud
cp .env.example .env
nano .env          # COMPTE_IDENTIFIANT, COMPTE_MOT_DE_PASSE, STOCKAGE_RACINE
node scripts/infos-disques.mjs   # vérifie la capacité du disque
node server.js                    # premier essai
```

### 2.5 Service systemd

`/etc/systemd/system/givecloud.service` :

```ini
[Unit]
Description=GiveCloud — cloud personnel auto-hébergé
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=pi
WorkingDirectory=/opt/givecloud
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production
# Le disque doit être monté, sinon on refuse d'écrire :
Environment=STOCKAGE_EXIGE_MONTAGE=1
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=/opt/givecloud /mnt/givecloud

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now givecloud
sudo systemctl status givecloud
journalctl -u givecloud -f      # les logs
```

**Sur un Pi Zero 2 W (512 Mo)**, remplace la ligne `ExecStart` par :

```ini
ExecStart=/usr/bin/node --max-old-space-size=256 server.js
```

La purge des sessions expirées tourne déjà à chaque démarrage du serveur ; pour la
lancer aussi en cours de journée (optionnel) :

```ini
# /etc/systemd/system/givecloud-nettoyage.service
[Unit]
Description=GiveCloud - purge des sessions expirees

[Service]
Type=oneshot
User=pi
WorkingDirectory=/opt/givecloud
EnvironmentFile=/opt/givecloud/.env
ExecStart=/usr/bin/node --input-type=module -e "import('./lib/sqlite.js').then(m => m.purgerSessionsExpirees(process.env))"
```

```ini
# /etc/systemd/system/givecloud-nettoyage.timer
[Unit]
Description=Purge GiveCloud deux fois par jour

[Timer]
OnCalendar=*-*-* 04,16:00:00
Persistent=true

[Install]
WantedBy=timers.target
```

```bash
sudo systemctl enable --now givecloud-nettoyage.timer
```

> Sur 512 Mo, évite d'ouvrir un navigateur sur le Pi : passe par SSH pour tout diagnostic.

---

## 3. Accès distant (Cloudflare Tunnel)

### 3.1 Domaine

Ajoute ton domaine chez Cloudflare (plan gratuit) → crée un enregistrement
**CNAME** `cloud.tondomaine.fr` pointant vers `tunnelID.cfargotunnel.com`
(la commande ci-dessous crée la ligne toute seule).

### 3.2 Installation de `cloudflared` sur le Pi

```bash
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg \
  | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" \
  | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt update && sudo apt install -y cloudflared
```

Puis dans le dashboard **Zero Trust → Networks → Tunnels → Create a tunnel** :

1. type **Cloudflared**, nom `givecloud` ;
2. copie la commande affichée et lance-la sur le Pi :
   `sudo cloudflared service install <TOKEN>` ;
3. onglet **Public Hostname** : sous-domaine `cloud`, domaine `tondomaine.fr`,
   service `http://localhost:8080`.

```bash
sudo systemctl status cloudflared
```

L'app est alors accessible sur `https://cloud.tondomaine.fr`, **sans ouvrir le moindre
port** sur la Freebox.

> **Variante 100 % terminal** (tunnel géré localement) : `cloudflared tunnel login`,
> `cloudflared tunnel create givecloud`, `cloudflared tunnel route dns givecloud
> cloud.tondomaine.fr`, puis `/etc/cloudflared/config.yml` ci-dessous et
> `sudo cloudflared service install`.

```yaml
tunnel: <TUNNEL-ID>
credentials-file: /etc/cloudflared/<TUNNEL-ID>.json
ingress:
  - hostname: cloud.tondomaine.fr
    service: http://127.0.0.1:8080
  - service: http_status:404
```

### 3.3 Limites à connaître

| Limite | Valeur | Contournement |
|---|---|---|
| Corps de requête (envoi) | **100 Mo** sur les plans Free/Pro/Business | le front découpe les envois en **32 Mo** |
| Envoi > 100 Mo | refusé par Cloudflare | idem : découpe automatique |
| Téléchargement | pas de limite | — |
| Non-HTML massif (vidéos) | contrat du plan gratuit | plan Workers Paid (5 $/mois) |

---

## 4. Configuration (`.env`)

| Variable | Rôle | Défaut |
|---|---|---|
| `COMPTE_IDENTIFIANT` | identifiant de connexion | **obligatoire** |
| `COMPTE_MOT_DE_PASSE` | mot de passe (haché en base) | **obligatoire** |
| `STOCKAGE_RACINE` | racine du disque qui porte les fichiers | `./stockage` |
| `BASE_DONNEES` | fichier SQLite | `./data/givecloud.db` |
| `SESSION_SECRET` | signature des cookies | généré au 1er démarrage |
| `PORT` / `HOST` | écoute réseau | `8080` / `0.0.0.0` |
| `MAX_FICHIER_MO` | taille max d'un fichier | `1024` (1 Go) |
| `QUOTA_MO` | plafond de stockage | `0` = tout le disque |
| `STOCKAGE_EXIGE_MONTAGE` | refuse d'écrire si le HDD n'est pas monté | `0` |
| `SESSION_COOKIE_SECURE` | cookie `Secure` | `auto` |
| `HTTPS_CERT` / `HTTPS_KEY` | HTTPS direct (sinon tunnel) | — |

> `.env` n'est **jamais** versionné. `.env.example` est le modèle à copier.

---

## 5. Utilisation

```bash
npm start                # démarre le serveur
npm run dev              # rechargement automatique
npm test                 # 33 tests de bout en bout (login, upload, Range, corbeille…)
npm run disques          # inventaire des disques + espace libre
npm run migrate          # migration Cloudflare (D1 + R2) → local
```

- Connexion : `http://<ip-du-pi>:8080` (en local) ou `https://cloud.tondomaine.fr`.
- L'interface affiche l'espace **restant réel** sur le disque.
- Les envois sont découpés en morceaux de **32 Mo** (sous la limite Cloudflare de
  100 Mo par requête) ; le serveur les écrit à la suite sur le disque.

---

## 6. Migration depuis Cloudflare (D1 + R2)

```bash
# .env.local : CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, D1_DATABASE_ID,
#              R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
node scripts/migrer-depuis-cloudflare.js             # simulation
node scripts/migrer-depuis-cloudflare.js --appliquer  # migration réelle
```

Le script copie les **métadonnées** (D1) et les **fichiers** (R2) vers le disque local,
en conservant les identifiants (les liens de partage restent valides).
Vérifie dans l'interface **avant** de supprimer le bucket R2 et la base D1.

---

## 7. Accès depuis la Chine (ou ailleurs)

- **Cloudflare Tunnel** : le trafic sort du Pi par `cloudflared` ; le client chinois
  touche un PoP **Cloudflare** (Hong Kong / Singapour / Tokyo). Latence 40–80 ms,
  mais l'IP de Cloudflare est parfois **throttlée** par le GFW aux heures de pointe.
- **Relais chinois (recommandé si la connexion est mauvaise)** : un petit VPS
  **Aliyun / Tencent Cloud** (~8 €/mois) devant le tunnel, qui sert de façade
  nationale. La Chine ne parle qu'au relais (rapide) ; le relais tire les données
  via le tunnel. Sans ICP → servir sur IP + port haut ; avec un domaine + 443
  en Chine continentale → **ICP obligatoire** (1–3 semaines).
- **Débit** : tout transite par l'**upload de la Freebox** (vitesse d'upload du
  serveur), quel que soit le tunnel.

---

## 8. Sécurité — l'essentiel

- Mots de passe **PBKDF2-SHA256** (210 000 itérations, sel unique) — jamais en clair.
- Sessions **révocables** (table `sessions`) : la déconnexion invalide le cookie.
- Cookie `HttpOnly` + `SameSite=Strict` (+ `Secure` en HTTPS).
- Anti-IDOR : chaque requête revérifie que le fichier appartient au compte.
- Anti-XSS : HTML/SVG/XML servis **en téléchargement**, jamais en ligne.
- Anti-traversée : clés de stockage validées (`<userId>/<fileId>`), chemins statiques
  résolus hors de `frontend/`.
- Limitation de débit sur la connexion et le changement de mot de passe.
- Le disque n'est jamais écrit si le point de montage n'est pas là
  (`STOCKAGE_EXIGE_MONTAGE=1`).

---

## 9. Arborescence

```
server.js                  point d'entrée (statique + API, zéro dépendance)
lib/app.js                 logique API (auth, upload 3 temps, streaming Range)
lib/sqlite.js              couche SQLite locale (node:sqlite)
lib/disque.js              stockage fichiers sur le HDD (racine, espace, flux)
db/schema.sql              schéma de la base (users, files, sessions, uploads, shares)
frontend/                  interface (HTML/CSS/JS vanilla, sans build)
scripts/infos-disques.mjs  inventaire des disques
scripts/migrer-depuis-cloudflare.js  migration D1 + R2 → local
scripts/legacy/            ancien outillage D1/R2 (migration uniquement)
scripts/test-e2e.mjs       tests de bout en bout
```

## Licence

MIT.
