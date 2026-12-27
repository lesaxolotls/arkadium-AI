require('dotenv').config();
const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');

let bot = null;
let state = 'disconnected';
let lastError = null;
const playerHistory = new Map();
const cooldowns = new Map();

function getBotStatus() {
  const position = bot?.entity?.position;
  return {
    state,
    username: bot?.username || process.env.MC_USERNAME || 'ArkadiumAI',
    connected: Boolean(bot && bot.entity && state === 'connected'),
    error: lastError,
    position: position ? {
      x: Math.round(position.x * 10) / 10,
      y: Math.round(position.y * 10) / 10,
      z: Math.round(position.z * 10) / 10
    } : null,
    dimension: bot?.game?.dimension || null,
    players: bot ? Object.keys(bot.players).filter(name => name !== bot.username).sort() : []
  };
}

function requireReadyBot() {
  if (!bot || state !== 'connected' || !bot.entity) {
    throw new Error('Le bot Minecraft n’est pas connecté ou n’a pas encore apparu.');
  }
  if (!bot.pathfinder) throw new Error('Le système de déplacement n’est pas prêt.');
  return bot;
}

function stopMovement() {
  const current = requireReadyBot();
  current.pathfinder.setGoal(null);
  return 'Le bot s’est arrêté.';
}

function followPlayer(playerName) {
  const current = requireReadyBot();
  const targetName = String(playerName || '').trim();
  if (!targetName) throw new Error('Indique le pseudo du joueur à suivre.');
  const player = current.players[targetName];
  if (!player?.entity) throw new Error(`Je ne vois pas le joueur "${targetName}". Il doit être connecté et proche.`);
  current.pathfinder.setGoal(new goals.GoalFollow(player.entity, 2), true);
  return `Je suis maintenant ${targetName}.`;
}

function gotoPosition(x, y, z) {
  const current = requireReadyBot();
  const coords = [x, y, z].map(Number);
  if (!coords.every(Number.isFinite)) throw new Error('Les coordonnées X, Y et Z doivent être des nombres.');
  if (coords.some(value => Math.abs(value) > 30000000) || coords[1] < -64 || coords[1] > 320) {
    throw new Error('Coordonnées hors limites.');
  }
  const [targetX, targetY, targetZ] = coords.map(Math.floor);
  current.pathfinder.setGoal(new goals.GoalNear(targetX, targetY, targetZ, 1));
  return `Je me dirige vers X:${targetX} Y:${targetY} Z:${targetZ}.`;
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
        { role: 'system', content: "Tu es ArkadiumAI, un joueur-robot sympathique sur le serveur Minecraft Arkadium. Tu parles uniquement français, avec des réponses courtes adaptées au chat Minecraft. Tu ne prétends pas pouvoir faire des actions que tu n'as pas effectuées. Pour te faire suivre : !ia suis-moi. Pour arrêter : !ia stop." },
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

  // Les commandes de déplacement sont traitées AVANT l'envoi à Groq.
  if (lower === '!ia suis-moi' || lower === '!ia suis moi' ||
      lower === '!arkadium suis-moi' || lower === '!arkadium suis moi') {
    try {
      const result = followPlayer(username);
      sendBotMessage(`@${username} D'accord, je te suis !`);
    } catch (error) {
      sendBotMessage(`@${username} ${error.message}`);
    }
    return;
  }

  if (lower === '!ia stop' || lower === '!ia arrête' ||
      lower === '!arkadium stop' || lower === '!arkadium arrête') {
    try {
      stopMovement();
      sendBotMessage(`@${username} D'accord, je m'arrête.`);
    } catch (error) {
      sendBotMessage(`@${username} ${error.message}`);
    }
    return;
  }

  const goMatch = lower.match(/^!ia\s+va\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)$/);
  if (goMatch) {
    try {
      const result = gotoPosition(goMatch[1], goMatch[2], goMatch[3]);
      sendBotMessage(`@${username} ${result}`);
    } catch (error) {
      sendBotMessage(`@${username} ${error.message}`);
    }
    return;
  }

  const isAddressed = lower.startsWith('!ia ') || lower.startsWith('!arkadium ') ||
    lower.includes('arkadiumai') || lower.includes('arkadium ai');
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

  const host = process.env.MC_HOST || '91.197.6.16';
  const port = Number(process.env.MC_PORT || 22099);
  const username = process.env.MC_USERNAME || 'ArkadiumAI';
  const auth = process.env.MC_AUTH || 'offline';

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

    // Paper 1.21.11 sends the required resource pack during CONFIGURATION.
    // Mineflayer 4.37.x can acknowledge it with a malformed UUID through
    // acceptResourcePack(); reply using the raw packet UUID instead.
    const acknowledgeResourcePack = packet => {
      try {
        const response = { result: 3 }; // ACCEPTED
        if (packet?.uuid !== undefined) response.uuid = packet.uuid;
        else if (packet?.hash !== undefined) response.hash = packet.hash;
        instance._client.write('resource_pack_receive', response);

        setTimeout(() => {
          try {
            const loaded = { result: 0 }; // SUCCESSFULLY_LOADED (headless bot)
            if (packet?.uuid !== undefined) loaded.uuid = packet.uuid;
            else if (packet?.hash !== undefined) loaded.hash = packet.hash;
            instance._client.write('resource_pack_receive', loaded);
          } catch (error) {
            console.warn('Accusé de réception du resource pack :', error.message);
          }
        }, 300);
        console.log('Resource pack Arkadium accepté par le bot (mode sans affichage).');
      } catch (error) {
        console.error('Impossible d’accepter le resource pack :', error.message);
      }
    };
    instance._client.on('add_resource_pack', acknowledgeResourcePack);
    instance._client.on('resource_pack_send', acknowledgeResourcePack);

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error("Connexion expirée vers Minecraft. Vérifie l’adresse 91.197.6.16:22099, que le serveur est démarré et que le pseudo est autorisé par la whitelist."));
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
      movements.canDig = false;
      instance.pathfinder.setMovements(movements);
      instance.chat('Salut ! Je suis ArkadiumAI. Écrivez !ia suivi de votre question ou !ia suis-moi pour me faire suivre.');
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

module.exports = {
  startBot, stopBot, getBotStatus, sendBotMessage,
  followPlayer, gotoPosition, stopMovement
};
