# CONFIGURATION DE LA DEV FACTORY — `dev-factory-ora`

> Documentation de référence de l'usine de développement asynchrone pilotée à distance pour le projet **Ora** (`ora-companion`).

---

## 1. Machine hôte & Réseau privé (Accès sécurisé)
- **Matériel :** Mac M1 (allumé H24 derrière une Livebox, aucun port NATé).
- **Nom d'hôte (ComputerName / LocalHostName / HostName) :** `dev-factory-ora`
- **Utilisateur macOS :** `olivier`
- **Accès distant sécurisé :** **Tailscale** (VPN mesh chiffré WireGuard, lancement au démarrage)
  - Partage d'écran natif macOS : `vnc://dev-factory-ora` (ou via sous-domaine Cloudflare en DNS uniquement / nuage gris vers l'IP Tailscale `100.x.y.z`).
  - SSH de secours : `ssh olivier@dev-factory-ora`

---

## 2. Stack locale & Conteneurs
- **Gestionnaire de paquets :** Homebrew (`/opt/homebrew/bin`)
- **Runtime :** Node.js v22 (`/opt/homebrew/bin/node`)
- **Moteur Docker :** **OrbStack** (léger, rapide, socket `/var/run/docker.sock`, lancement au démarrage)
- **Éditeur :** Visual Studio Code
- **Agent de codage :** **Claude Code CLI** (`/opt/homebrew/bin/claude`)
- **Git & GitHub :** `git` + **GitHub CLI (`gh`)** pour les branches, push et Pull Requests.

---

## 3. HTTPS local (`*.localdev.test`) & Reverse-Proxy Traefik
- **Autorité locale :** `mkcert` (certificat wildcard `*.localdev.test`, `localhost`, `127.0.0.1`)
- **Entrées `/etc/hosts` :**
  ```text
  127.0.0.1 app.localdev.test auth.localdev.test
  ```
- **Dossier d'infrastructure :** `~/infra/traefik/`
  - `traefik.yml` — Redirection HTTP (`80`) → HTTPS (`443`), provider Docker sur le réseau `proxy`, provider fichier `/etc/traefik/dynamic`
  - `dynamic/tls.yml` — Déclaration des certificats `localdev.pem` et `localdev-key.pem`
  - `docker-compose.yml` — Image `traefik:v3.2`, réseau Docker externe `proxy`
- **Règle de branchement pour les futurs services Docker :**
  - Connecter le conteneur au réseau externe `proxy`
  - Application Next.js : `Host(\`app.localdev.test\`)` → port `3000`
  - Keycloak : `Host(\`auth.localdev.test\`)` → port `8080`

---

## 4. Exposition externe & Preview (Cloudflare Tunnel)
- **Domaine Cloudflare :** `kervoasdoue.com`
- **Nom du tunnel :** `dev-factory-ora`
- **Fichier de configuration :** `~/.cloudflared/config.yml`
- **Routage des sous-domaines (HTTPS automatique, zéro port ouvert sur la Livebox) :**
  - `https://preview.kervoasdoue.com` → `https://127.0.0.1:443` (`httpHostHeader: app.localdev.test`, `noTLSVerify: true`)
  - `https://auth.kervoasdoue.com` → `https://127.0.0.1:443` (`httpHostHeader: auth.localdev.test`, `noTLSVerify: true`)
- **Service système :** installé via `sudo cloudflared service install`

---

## 5. Orchestrateur Telegram (Pilotage asynchrone)
- **Dossier :** `~/infra/telegram-orchestrator/`
  - `index.mjs` — Écoute Telegram en *long polling*, filtre strictement `ALLOWED_USER_ID`, lance `/opt/homebrew/bin/claude` via `spawn` dans `PROJECT_DIR` (timeout 15 min, `stdio: ['ignore', 'pipe', 'pipe']`).
  - `.env` — Contient `TELEGRAM_BOT_TOKEN`, `ALLOWED_USER_ID`, `PROJECT_DIR` (`/Users/olivier/workspace/ora-companion`), `PREVIEW_URL` (`https://preview.kervoasdoue.com`).
  - `bot.log` / `bot.err.log` — Journaux d'exécution.
- **Commandes Telegram disponibles :**
  - `/start` — Message d'accueil et rappel des commandes
  - `/status` — Avancement en direct (chrono, tâche en cours, derniers logs)
  - `/stop` — Interruption propre (`SIGTERM`) du processus Claude Code en cours
  - *Tout autre message texte* — Lancé comme instruction dans Claude Code
- **Service permanent macOS (`launchd`) :**
  - Fichier : `~/Library/LaunchAgents/com.ora.telegram-orchestrator.plist`
  - Label : `com.ora.telegram-orchestrator` (`RunAtLoad: true`, `KeepAlive: true`)
  - Redémarrer après modification :
    ```bash
    launchctl kickstart -k gui/$(id -u)/com.ora.telegram-orchestrator
    ```

---

## 6. Projet actif — Ora (`ora-companion`)
- **Répertoire local :** `~/workspace/ora-companion/`
- **Spécification principale :** `~/workspace/ora-companion/CLAUDE.md`
- **Produit :** Compagnon IA du quotidien multi-thématiques (lancement : **Cinéma**, extensible vers Séries, Voyages, Cuisine) avec profilage dynamique transverse partagé (`UserProfileTrait` + `profileSummary`).
- **Stack :** Next.js (App Router, TypeScript strict, PWA), Tailwind CSS + Design System, Prisma + PostgreSQL, Keycloak, Vercel AI SDK, Whisper, Playwright.

---

## 7. Commandes de maintenance rapide
```bash
# État de Traefik
docker ps

# Logs du bot Telegram en direct
tail -f ~/infra/telegram-orchestrator/bot.log

# Redémarrer l'orchestrateur Telegram
launchctl kickstart -k gui/$(id -u)/com.ora.telegram-orchestrator

# Arrêter manuellement Claude Code en cas de blocage
pkill -f "/opt/homebrew/bin/claude"

# Valider la config Cloudflare Tunnel
cloudflared tunnel ingress validate
```