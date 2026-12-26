# Arkadium AI

Assistant IA francophone avec interface web et bot Minecraft Java.

## Fonctions

- Chat web avec Groq (clé conservée côté serveur).
- Bot Mineflayer pour Minecraft Java 1.21.11.
- Réponses dans le chat avec `!ia ta question` ou en mentionnant ArkadiumAI.
- Commandes limitées : `!arkadium suis-moi` et `!arkadium stop`.
- Authentification offline pour le serveur Aternos configuré en mode Crack.

## Prérequis

- Node.js 22 ou supérieur.
- Une clé API Groq pour les réponses IA.
- Le serveur Aternos doit être démarré manuellement.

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

- Hôte : `Arkadium.aternos.me`
- Port : `56280`
- Version : `1.21.11`
- Authentification : `offline` (serveur Crack)

## Important

Le bot est un client séparé : il ne démarre pas le serveur Aternos et ne fonctionne que lorsque le processus Node.js tourne et que le serveur est en ligne. En mode Crack, le pseudo du bot n'est pas une identité vérifiée. Active la whitelist Aternos et autorise uniquement les pseudos que tu contrôles. N'utilise pas le bot pour contourner les règles Aternos ou maintenir artificiellement le serveur actif.

## API

- `GET /api/status`
- `POST /api/bot/connect`
- `POST /api/bot/disconnect`
- `POST /api/bot/say` avec `{"message":"Bonjour" }`
- `POST /api/chat` avec `{"message":"Salut" }`
- `GET /health`
