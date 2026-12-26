const micBtn = document.getElementById('micBtn');
const sendBtn = document.getElementById('sendBtn');
const textInput = document.getElementById('textInput');
const transcription = document.getElementById('transcription');
const chat = document.getElementById('chat');
const clearBtn = document.getElementById('clearBtn');
const connectBtn = document.getElementById('connectBtn');
const disconnectBtn = document.getElementById('disconnectBtn');
const botState = document.getElementById('botState');
const botDot = document.getElementById('botDot');
const statusDot = document.getElementById('statusDot');
const aiStatus = document.getElementById('aiStatus');
const followPlayerInput = document.getElementById('followPlayer');
const followBtn = document.getElementById('followBtn');
const coordX = document.getElementById('coordX');
const coordY = document.getElementById('coordY');
const coordZ = document.getElementById('coordZ');
const goBtn = document.getElementById('goBtn');
const stopMoveBtn = document.getElementById('stopMoveBtn');
const botPosition = document.getElementById('botPosition');
const movementStatus = document.getElementById('movementStatus');
const playerList = document.getElementById('playerList');
const playerCount = document.getElementById('playerCount');
const serverMessage = document.getElementById('serverMessage');
const sendServerMessageBtn = document.getElementById('sendServerMessageBtn');

let recognition = null;
let listening = false;
let sending = false;

function addMessage(type, text) {
  const welcome = chat.querySelector('.welcome');
  if (welcome) welcome.remove();
  const row = document.createElement('div');
  row.className = 'message ' + type;
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  row.appendChild(bubble);
  chat.appendChild(row);
  chat.scrollTop = chat.scrollHeight;
}

async function api(url, body) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw new Error(data.error || 'Erreur serveur');
  return data;
}

async function refreshStatus() {
  try {
    const data = await api('/api/status');
    const connected = data.bot.connected;
    const players = Array.isArray(data.bot.players) ? data.bot.players : [];
    playerCount.textContent = String(players.length);
    playerList.textContent = players.length ? players.join(' · ') : 'Aucun autre joueur connecté';
    botState.textContent = connected ? 'Connecté : ' + data.bot.username : data.bot.state === 'connecting' ? 'Connexion en cours…' : 'Déconnecté';
    botDot.classList.toggle('online', connected);
    connectBtn.disabled = connected || data.bot.state === 'connecting';
    disconnectBtn.disabled = !connected && data.bot.state !== 'connecting';
    statusDot.classList.toggle('online', true);
    aiStatus.textContent = data.aiConfigured ? 'IA Groq configurée' : 'Clé Groq à configurer dans .env';
    if (data.bot.position) {
      const p = data.bot.position;
      botPosition.textContent = `X ${p.x} · Y ${p.y} · Z ${p.z}`;
    } else {
      botPosition.textContent = 'Inconnue';
    }
    const ready = connected && Boolean(data.bot.position);
    followBtn.disabled = !ready;
    goBtn.disabled = !ready;
    stopMoveBtn.disabled = !ready;
    sendServerMessageBtn.disabled = !connected;
    if (data.bot.error && !connected) botState.title = data.bot.error;
  } catch {
    botState.textContent = 'Backend non démarré';
    botDot.classList.remove('online');
    connectBtn.disabled = true;
    followBtn.disabled = true;
    goBtn.disabled = true;
    stopMoveBtn.disabled = true;
    sendServerMessageBtn.disabled = true;
    playerList.textContent = 'Backend indisponible';
    playerCount.textContent = '0';
    aiStatus.textContent = 'Lance le serveur avec npm start';
    botPosition.textContent = 'Inconnue';
  }
}

async function runMovement(url, body) {
  movementStatus.textContent = 'Commande envoyée…';
  followBtn.disabled = true;
  goBtn.disabled = true;
  stopMoveBtn.disabled = true;
  try {
    const data = await api(url, body);
    movementStatus.textContent = data.message || 'Commande effectuée.';
  } catch (error) {
    movementStatus.textContent = 'Erreur : ' + error.message;
  } finally {
    await refreshStatus();
  }
}

followBtn.addEventListener('click', () => {
  const player = followPlayerInput.value.trim();
  if (!player) {
    movementStatus.textContent = 'Entre le pseudo du joueur à suivre.';
    return;
  }
  runMovement('/api/bot/follow', { player });
});

goBtn.addEventListener('click', () => {
  if ([coordX.value, coordY.value, coordZ.value].some(value => value.trim() === '')) {
    movementStatus.textContent = 'Renseigne les trois coordonnées X, Y et Z.';
    return;
  }
  runMovement('/api/bot/move', {
    x: Number(coordX.value), y: Number(coordY.value), z: Number(coordZ.value)
  });
});

stopMoveBtn.addEventListener('click', () => runMovement('/api/bot/stop', {}));

async function sendMinecraftMessage() {
  const message = serverMessage.value.trim();
  if (!message) {
    movementStatus.textContent = 'Écris un message à envoyer dans Minecraft.';
    return;
  }
  sendServerMessageBtn.disabled = true;
  try {
    const data = await api('/api/bot/say', { message });
    movementStatus.textContent = data.message || 'Message envoyé.';
    serverMessage.value = '';
  } catch (error) {
    movementStatus.textContent = 'Erreur : ' + error.message;
  } finally {
    await refreshStatus();
  }
}
sendServerMessageBtn.addEventListener('click', sendMinecraftMessage);
serverMessage.addEventListener('keydown', event => {
  if (event.key === 'Enter') sendMinecraftMessage();
});

connectBtn.addEventListener('click', async () => {
  connectBtn.disabled = true;
  botState.textContent = 'Connexion en cours…';
  try {
    const data = await api('/api/bot/connect', {});
    addMessage('ai', data.message);
  } catch (error) {
    addMessage('ai', 'Connexion impossible : ' + error.message);
  }
  await refreshStatus();
});

disconnectBtn.addEventListener('click', async () => {
  try {
    await api('/api/bot/disconnect', {});
    addMessage('ai', 'Déconnexion demandée.');
  } catch (error) {
    addMessage('ai', error.message);
  }
  await refreshStatus();
});

async function sendMessage() {
  const message = textInput.value.trim();
  if (!message || sending) return;
  sending = true;
  addMessage('user', message);
  textInput.value = '';
  transcription.textContent = 'Arkadium AI réfléchit…';
  try {
    const data = await api('/api/chat', { message });
    addMessage('ai', data.answer);
    speak(data.answer);
    transcription.textContent = 'Réponse terminée';
  } catch (error) {
    addMessage('ai', 'Je ne peux pas répondre pour le moment : ' + error.message);
    transcription.textContent = 'Erreur';
  } finally {
    sending = false;
  }
}

sendBtn.addEventListener('click', sendMessage);
textInput.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    sendMessage();
  }
});

function speak(text) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'fr-FR';
  utterance.rate = 1;
  utterance.pitch = 1;
  utterance.onstart = () => { aiStatus.textContent = 'Arkadium AI parle…'; };
  utterance.onend = () => { aiStatus.textContent = 'Assistant prêt'; };
  window.speechSynthesis.speak(utterance);
}

clearBtn.addEventListener('click', () => {
  chat.innerHTML = '<section class="welcome"><div class="robot">🤖</div><h2>Bonjour 👋</h2><p>Je suis <strong>Arkadium AI</strong>.<br>Je peux discuter avec toi et rejoindre ton serveur Minecraft.</p></section>';
  transcription.textContent = 'Prêt à discuter';
  window.speechSynthesis?.cancel();
});

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = 'fr-FR';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onstart = () => {
    listening = true;
    micBtn.classList.add('listening');
    micBtn.textContent = '⏹️';
    transcription.textContent = 'Je t’écoute…';
  };
  recognition.onresult = event => {
    let finalText = '';
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) finalText += event.results[i][0].transcript;
      else interim += event.results[i][0].transcript;
    }
    transcription.textContent = finalText || interim || 'Je t’écoute…';
    if (finalText) {
      textInput.value = finalText;
      sendMessage();
    }
  };
  recognition.onerror = event => { transcription.textContent = 'Erreur microphone : ' + event.error; };
  recognition.onend = () => {
    listening = false;
    micBtn.classList.remove('listening');
    micBtn.textContent = '🎙️';
  };
  micBtn.addEventListener('click', () => {
    if (listening) recognition.stop();
    else {
      try { recognition.start(); } catch (error) { console.error(error); }
    }
  });
} else {
  micBtn.disabled = true;
  micBtn.title = 'Reconnaissance vocale indisponible dans ce navigateur';
}

refreshStatus();
setInterval(refreshStatus, 2500);
