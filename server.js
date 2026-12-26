require('dotenv').config();
const express = require('express');
const path = require('path');
const { handleMcpPost, handleMcpMethodNotAllowed } = require('./mcp-server');
const {
  startBot, stopBot, getBotStatus, sendBotMessage,
  followPlayer, gotoPosition, stopMovement
} = require('./minecraft');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
app.use(express.json({ limit: '20kb' }));

// Endpoint MCP distant (Streamable HTTP), protégé par jeton Bearer.
app.post('/mcp', handleMcpPost);
app.get('/mcp', handleMcpMethodNotAllowed);
app.delete('/mcp', handleMcpMethodNotAllowed);
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.static(__dirname));

const conversation = [];
const MAX_HISTORY = 12;

async function askGroq(message, history = []) {
  if (!process.env.GROQ_API_KEY) {
    throw new Error('Clé GROQ_API_KEY absente. Ajoute-la dans le fichier .env.');
  }

  const response = await fetch(process.env.GROQ_API_URL || 'https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
      temperature: 0.7,
      max_tokens: 350,
      messages: [
        { role: 'system', content: "Tu es Arkadium AI, un assistant francophone amical intégré au serveur Minecraft Arkadium. Réponds en français, naturellement et brièvement. Tu ne prétends jamais avoir effectué une action Minecraft que le bot n'a pas réellement faite. Tu ne demandes jamais de mot de passe, de clé API ou d'information privée." },
        ...history,
        { role: 'user', content: message }
      ]
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `Erreur Groq HTTP ${response.status}`);
  return data.choices?.[0]?.message?.content?.trim() || "Je n'ai pas réussi à formuler une réponse.";
}

app.get('/api/status', (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.GROQ_API_KEY),
    bot: getBotStatus(),
    server: { host: process.env.MC_HOST || 'Arkadium.aternos.me', port: Number(process.env.MC_PORT || 56280), version: process.env.MC_VERSION || '1.21.11' }
  });
});

app.post('/api/bot/connect', async (_req, res) => {
  try {
    const result = await startBot();
    res.json({ ok: true, message: result });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.post('/api/bot/disconnect', (_req, res) => {
  stopBot();
  res.json({ ok: true, message: 'Déconnexion demandée.' });
});

app.post('/api/bot/say', (req, res) => {
  const message = String(req.body?.message || '').trim().slice(0, 180);
  if (!message) return res.status(400).json({ ok: false, error: 'Message vide.' });
  try {
    sendBotMessage(message);
    res.json({ ok: true, message: 'Message envoyé dans le chat Minecraft.' });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.post('/api/bot/follow', (req, res) => {
  try {
    const player = String(req.body?.player || '').trim();
    const message = followPlayer(player);
    res.json({ ok: true, message });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.post('/api/bot/move', (req, res) => {
  try {
    const { x, y, z } = req.body || {};
    const message = gotoPosition(x, y, z);
    res.json({ ok: true, message });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.post('/api/bot/stop', (_req, res) => {
  try {
    const message = stopMovement();
    res.json({ ok: true, message });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.post('/api/chat', async (req, res) => {
  const message = String(req.body?.message || '').trim().slice(0, 1200);
  if (!message) return res.status(400).json({ ok: false, error: 'Message vide.' });
  try {
    const answer = await askGroq(message, conversation);
    conversation.push({ role: 'user', content: message }, { role: 'assistant', content: answer });
    while (conversation.length > MAX_HISTORY) conversation.shift();
    res.json({ ok: true, answer });
  } catch (error) {
    res.status(503).json({ ok: false, error: error.message });
  }
});

app.get('/health', (_req, res) => res.json({ ok: true, service: 'Arkadium AI' }));

// En Docker, HOST=0.0.0.0 est requis dans le conteneur.
// Docker Compose ne publie toutefois le port que sur localhost.
app.listen(PORT, HOST, () => {
  console.log(`Arkadium AI disponible sur http://localhost:${PORT}`);
  console.log(`Minecraft cible : ${process.env.MC_HOST || 'Arkadium.aternos.me'}:${process.env.MC_PORT || 56280}`);
});
