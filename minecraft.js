require('dotenv').config();
const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');

let bot = null;
let state = 'disconnected';
let lastError = null;
const playerHistory = new Map();
const cooldowns = new Map();

function getBotStatus() {
  return {
    state,
    username: bot?.username || process.env.MC_USERNAME || 'ArkadiumAI',
    connected: Boolean(bot && bot.entity && state === 'connected'),
    error: lastError
  };
}

function stopBot() {
  if (bot) {
    const current = bot;
    bot = null;
    state = 'disconnecting';
    try { current.quit('Arkadium AI arrêt'); } catch {}
  } else {
    state = 'disconnected';
  }
}

function sendBotMessage(message) {
  if (!bot || state !== 'connected') throw new Error('Le bot Minecraft n’est pas connecté.');
  bot.chat(String(message).slice(0, 180));
}

async function askMinecraftAI(playerName, message) {
  if (!process.env.GROQ_API_KEY) {
    sendBotMessage(`@${playerName} Mon IA n'est pas encore configurée. L'administrateur doit ajouter la clé Groq.`);
    return;
  }

  const history = playerHistory.get(playerName) || [];
  const response = await fetch(process.env.GROQ_API_URL || 'https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
      temperature: 0.7,
      max_tokens: 120,
      messages: [
        { role: 'system', content: "Tu es ArkadiumAI, un joueur-robot sympathique sur le serveur Minecraft Arkadium. Tu parles uniquement français, avec des réponses courtes adaptées au chat Minecraft. Tu ne prétends pas pouvoir faire des actions que tu n'as pas effectuées. Si on te demande de suivre, tu peux dire que la commande est !arkadium suis-moi. Pour arrêter de suivre : !arkadium stop." },
        ...history,
        { role: 'user', content: message }
      ]
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `Groq HTTP ${response.status}`);
  const answer = data.choices?.[0]?.message?.content?.trim() || 'Je ne sais pas quoi répondre.';
  history.push({ role: 'user', content: message }, { role: 'assistant', content: answer });
  playerHistory.set(playerName, history.slice(-8));
  sendBotMessage(`@${playerName} ${answer}`.slice(0, 250));
}

function handlePlayerMessage(username, rawMessage) {
  if (!bot || username === bot.username) return;
  const message = rawMessage.trim();
  const lower = message.toLowerCase();
  const isAddressed = lower.startsWith('!ia ') || lower.startsWith('!arkadium ') ||
    lower.includes('arkadiumai') || lower.includes('arkadium ai');

  if (lower === '!arkadium suis-moi' || lower === '!arkadium suis moi') {
    const player = bot.players[username];
    if (!player?.entity) return sendBotMessage(`@${username} Je ne te vois pas pour le moment.`);
    bot.pathfinder.setGoal(new goals.GoalFollow(player.entity, 2), true);
    return sendBotMessage(`D'accord @${username}, je te suis !`);
  }

  if (lower === '!arkadium stop' || lower === '!arkadium arrête') {
    bot.pathfinder.setGoal(null);
    return sendBotMessage(`D'accord @${username}, je m'arrête.`);
  }

  if (!isAddressed) return;
  const now = Date.now();
  if (now - (cooldowns.get(username) || 0) < 4500) return;
  cooldowns.set(username, now);

  const question = message.replace(/^!ia\s+/i, '').replace(/^!arkadium\s+/i, '').trim();
  if (!question) return sendBotMessage(`@${username} Écris !ia suivi de ta question.`);

  askMinecraftAI(username, question).catch(error => {
    console.error('Erreur IA Minecraft:', error.message);
    if (bot && state === 'connected') sendBotMessage(`@${username} Désolé, je rencontre un problème avec mon IA.`);
  });
}

function startBot() {
  if (bot && ['connecting', 'connected'].includes(state)) {
    return Promise.resolve('Le bot est déjà connecté ou en cours de connexion.');
  }

  const host = process.env.MC_HOST || 'Arkadium.aternos.me';
  const port = Number(process.env.MC_PORT || 56280);
  const username = process.env.MC_USERNAME || 'ArkadiumAI';
  const auth = process.env.MC_AUTH || 'microsoft';

  state = 'connecting';
  lastError = null;

  return new Promise((resolve, reject) => {
    let settled = false;
    const instance = mineflayer.createBot({
      host,
      port,
      username,
      auth,
      version: process.env.MC_VERSION || '1.21.11',
      hideErrors: false
    });
    bot = instance;
    instance.loadPlugin(pathfinder);

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Connexion toujours en cours. Vérifie que le serveur Aternos est démarré.'));
      }
    }, 25000);

    instance.once('login', () => {
      state = 'connected';
      lastError = null;
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        resolve('Connexion Minecraft établie.');
      }
    });

    instance.once('spawn', () => {
      if (!bot || bot !== instance) return;
      const movements = new Movements(instance);
      instance.pathfinder.setMovements(movements);
      instance.chat('Salut ! Je suis ArkadiumAI, votre assistant IA. Écrivez !ia suivi de votre question.');
    });

    instance.on('chat', (player, message) => handlePlayerMessage(player, message));
    instance.on('kicked', reason => {
      lastError = typeof reason === 'string' ? reason : JSON.stringify(reason);
      console.warn('Bot expulsé:', lastError);
    });
    instance.on('error', error => {
      lastError = error.message;
      console.error('Erreur Minecraft:', error.message);
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(error);
      }
    });
    instance.on('end', reason => {
      if (bot === instance) bot = null;
      state = 'disconnected';
      if (reason) lastError = String(reason);
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        reject(new Error(lastError || 'Connexion Minecraft terminée.'));
      }
    });
  });
}

module.exports = { startBot, stopBot, getBotStatus, sendBotMessage };
