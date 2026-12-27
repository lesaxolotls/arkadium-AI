# Arkadium AI

Assistant IA francophone avec interface web et bot Minecraft Java.

## Fonctions

- Chat web avec Groq (clé conservée côté serveur).
- Bot Mineflayer pour Minecraft Java 1.21.11.
- Réponses dans le chat avec `!ia ta question` ou en mentionnant ArkadiumAI.
- Commandes limitées : `!arkadium suis-moi` et `!arkadium stop`.
- Authentification offline pour le serveur Arkadium configuré en mode offline.
- Accusé de réception du resource pack côté bot headless (le bot ne télécharge ni n'affiche les textures).

## Prérequis

- Node.js 22 ou supérieur.
- Une clé API Groq pour les réponses IA.
- Le serveur Arkadium MineStrator doit être démarré avant la connexion. Le pseudo `ArkadiumAI` doit être ajouté à la whitelist du serveur. Le bot répond aux paquets de resource pack sans télécharger les textures : c'est nécessaire pour rejoindre le serveur qui exige le pack, mais le bot ne l'affiche pas.

## Installation

```bash
npm install
```

Copie `.env.example` vers `.env`, puis renseigne `GROQ_API_KEY`. Ne publie jamais ce fichier.

Lance ensuite :

```bash
npm start
```

Ouvre http://localhost:3000 et clique sur « Connecter le bot ».

## Serveur configuré

- Hôte : `91.197.6.16`
- Port : `22099`
- Version : `1.21.11`
- Authentification : `offline` (serveur Crack)

## Important

Le bot est un client séparé : il ne démarre pas le serveur Minecraft et ne fonctionne que lorsque le processus Node.js tourne et que le serveur est en ligne. En mode Crack, le pseudo du bot n'est pas une identité vérifiée. Active la whitelist Aternos et autorise uniquement les pseudos que tu contrôles. N'utilise pas le bot pour contourner les règles Aternos ou maintenir artificiellement le serveur actif.

## API

- `GET /api/status`
- `POST /api/bot/connect`
- `POST /api/bot/disconnect`
- `POST /api/bot/say` avec `{"message":"Bonjour" }`
- `POST /api/chat` avec `{"message":"Salut" }`
- `GET /health`


## Docker (recommandé)

Prérequis : Docker Desktop avec le moteur Linux démarré.

1. Clone le dépôt et place-toi dans le dossier :
   `git clone https://github.com/lesaxolotls/arkadium-AI.git`
   `cd arkadium-AI`
2. Crée le fichier de configuration :
   `cp .env.example .env` (PowerShell : `Copy-Item .env.example .env`)
3. Ouvre `.env` et ajoute ta clé `GROQ_API_KEY`.
4. Construis et démarre :
   `docker compose up -d --build`
5. Ouvre http://localhost:3000.
6. Voir les journaux : `docker compose logs -f`.
7. Arrêter : `docker compose down`.

Le port est publié uniquement sur `127.0.0.1` (ordinateur local), pas sur Internet. Le fichier `.env` est fourni au conteneur mais exclu de l'image Git/Docker. Le conteneur redémarre automatiquement après un redémarrage de Docker. Il ne peut pas démarrer Aternos : le serveur doit être lancé séparément.

## Fonctions du tableau de bord

- Voir les joueurs présents et leur nombre.
- Envoyer un message directement dans le chat Minecraft.
- Faire suivre le bot par un joueur, aller à des coordonnées et arrêter son déplacement.
- Voir la position actuelle du bot et son état.

## Commandes Minecraft

- `!ia suis-moi` : le bot suit la personne qui a écrit la commande.
- `!ia stop` : arrête le déplacement.
- `!ia va 100 65 -20` : marche vers les coordonnées.
- `!ia ta question` : pose une question à l'IA.

## Serveur MCP (connexion avec un client IA compatible MCP)

Arkadium AI expose un serveur MCP Streamable HTTP sur `/mcp`. Il permet à un client MCP autorisé de consulter l'état du bot et d'effectuer des actions Minecraft.

### Outils disponibles

- `minecraft_status` : état, position et dimension du bot.
- `minecraft_players` : liste des joueurs visibles.
- `minecraft_send_message` : envoie un message normal dans le chat (les commandes commençant par `/` sont refusées).
- `minecraft_follow_player` : suit un joueur visible.
- `minecraft_move_to` : marche vers X, Y, Z.
- `minecraft_stop` : arrête le déplacement.

### Activer le MCP

Dans le fichier `.env`, définis `MCP_AUTH_TOKEN` avec un secret aléatoire long. Sous PowerShell, tu peux en générer un avec :

```powershell
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$token = [Convert]::ToBase64String($bytes)
$rng.Dispose()
"MCP_AUTH_TOKEN=$token" | Add-Content .env
```

L'URL locale est `http://localhost:3000/mcp`. Le client MCP doit envoyer l'en-tête HTTP `Authorization: Bearer <MCP_AUTH_TOKEN>`. Ne partage jamais ce jeton et ne le mets jamais dans le frontend ou dans GitHub.

Avec Docker, reconstruis après la modification :

```powershell
docker compose up -d --build
```

**Accès distant :** le Compose fourni publie volontairement le port uniquement sur `127.0.0.1`. Pour connecter un client hébergé ailleurs, déploie Arkadium AI derrière un reverse proxy HTTPS et configure une authentification adaptée. N'expose jamais directement le port sans HTTPS et protection. Ce serveur MCP est une API technique ; sa présence ne connecte pas automatiquement cette conversation ChatGPT. Il faut un client ou une intégration ChatGPT qui accepte les serveurs MCP distants et son mode d'authentification.
