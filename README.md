# Arkadium AI

Assistant IA francophone avec interface web et bot Minecraft Java.

## Fonctions

- Chat web avec Groq (clé conservée côté serveur).
- Bot Mineflayer pour Minecraft Java 1.21.11.
- Réponses dans le chat avec `!ia ta question` ou en mentionnant ArkadiumAI.
- Commandes limitées : `!arkadium suis-moi` et `!arkadium stop`.
- Connexion Microsoft pour les serveurs Minecraft en mode premium.

## Prérequis

- Node.js 22 ou supérieur.
- Un compte Minecraft Java officiel si le serveur Aternos utilise le mode premium.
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

Au premier login Microsoft, Mineflayer affiche un code et une adresse de connexion dans le terminal. Termine l'autorisation avec le compte Minecraft Java qui sera utilisé par le bot. Les jetons sont gérés par le mécanisme d'authentification de Mineflayer ; ne les publie pas.

## Serveur configuré

- Hôte : `Arkadium.aternos.me`
- Port : `56280`
- Version : `1.21.11`

## Important

Le bot est un client séparé : il ne démarre pas le serveur Aternos et ne fonctionne que lorsque le processus Node.js tourne et que le serveur est en ligne. Il ne faut pas utiliser le bot pour contourner les règles Aternos ou maintenir artificiellement le serveur actif.

Si le serveur est en mode non-premium, change `MC_AUTH=offline` uniquement après avoir vérifié ce réglage dans Aternos. En mode premium, garde `MC_AUTH=microsoft`.

## API

- `GET /api/status`
- `POST /api/bot/connect`
- `POST /api/bot/disconnect`
- `POST /api/bot/say` avec `{"message":"Bonjour" }`
- `POST /api/chat` avec `{"message":"Salut" }`
- `GET /health`
