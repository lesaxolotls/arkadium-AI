require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mineflayer = require('mineflayer');
const { Rcon } = require('rcon-client');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');

const net = require('node:net');
const { domainToASCII } = require('node:url');
const CONFIG_FILE = process.env.MC_CONFIG_FILE || path.join(__dirname, 'server-config.json');

function normalizeServerTarget(host, port) {
  let cleanHost = String(host ?? '').trim();
  const rawPort = String(port ?? '').trim();
  if (!cleanHost) throw new Error('Indique l’adresse IP ou le nom de domaine du serveur.');
  if (!/^\d+$/.test(rawPort)) throw new Error('Le port doit être un nombre entier entre 1 et 65535.');
  const cleanPort = Number(rawPort);
  if (!Number.isInteger(cleanPort) || cleanPort < 1 || cleanPort > 65535) {
    throw new Error('Le port doit être compris entre 1 et 65535.');
  }
  if (cleanHost.startsWith('[') && cleanHost.endsWith(']')) cleanHost = cleanHost.slice(1, -1);
  if (net.isIP(cleanHost) === 6 || net.isIP(cleanHost) === 4) return { host: cleanHost, port: cleanPort };
  if (/^[\d.]+$/.test(cleanHost)) throw new Error('Cette adresse IPv4 est invalide.');

  cleanHost = domainToASCII(cleanHost.replace(/\.$/, '')).toLowerCase();
  if (!cleanHost || cleanHost.length > 253) throw new Error('Nom de domaine invalide.');
  const labels = cleanHost.split('.');
  if (labels.some(label => !label || label.length > 63 ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
    throw new Error('Adresse invalide. Utilise une IPv4, une IPv6 ou un nom de domaine valide.');
  }
  return { host: cleanHost, port: cleanPort };
}

function loadServerTarget() {
  try {
    const saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    return normalizeServerTarget(saved.host, saved.port);
  } catch {
    try {
      return normalizeServerTarget(process.env.MC_HOST || '91.197.6.16', process.env.MC_PORT || '22099');
    } catch {
      return { host: '91.197.6.16', port: 22099 };
    }
  }
}
let serverTarget = loadServerTarget();
let bot = null;
let rconClient = null;
let rconConnecting = null;
let state = 'disconnected';
let lastError = null;
const playerHistory = new Map();
const cooldowns = new Map();

function getServerTarget() { return { ...serverTarget }; }
function setServerTarget(host, port) {
  const nextTarget = normalizeServerTarget(host, port);
  if (bot && ['connecting', 'connected'].includes(state)) {
    throw new Error('Déconnecte le bot avant de changer de serveur.');
  }
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(nextTarget, null, 2), { mode: 0o600 });
  serverTarget = nextTarget;
  return getServerTarget();
}

function getBotStatus() {
  const position = bot?.entity?.position;
  return {
    state, username: bot?.username || process.env.MC_USERNAME || 'ArkadiumAI',
    connected: Boolean(bot && bot.entity && state === 'connected'), error: lastError,
    position: position ? { x: Math.round(position.x * 10) / 10, y: Math.round(position.y * 10) / 10, z: Math.round(position.z * 10) / 10 } : null,
    dimension: bot?.game?.dimension || null,
    players: bot ? Object.keys(bot.players).filter(name => name !== bot.username).sort() : []
  };
}
function requireReadyBot() {
  if (!bot || state !== 'connected' || !bot.entity) throw new Error('Le bot Minecraft n’est pas connecté ou n’a pas encore apparu.');
  if (!bot.pathfinder) throw new Error('Le système de déplacement n’est pas prêt.');
  return bot;
}
function stopMovement() { requireReadyBot().pathfinder.setGoal(null); return 'Le bot s’est arrêté.'; }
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
  if (coords.some(value => Math.abs(value) > 30000000) || coords[1] < -64 || coords[1] > 320) throw new Error('Coordonnées hors limites.');
  const [targetX, targetY, targetZ] = coords.map(Math.floor);
  current.pathfinder.setGoal(new goals.GoalNear(targetX, targetY, targetZ, 1));
  return `Je me dirige vers X:${targetX} Y:${targetY} Z:${targetZ}.`;
}
function stopBot() {
  if (bot) {
    const current = bot; bot = null; state = 'disconnecting';
    try { current.quit('Arkadium AI arrêt'); } catch {}
  } else state = 'disconnected';
}
function sendBotMessage(message) {
  if (!bot || state !== 'connected') throw new Error('Le bot Minecraft n’est pas connecté.');
  bot.chat(String(message).slice(0, 180));
}
const BLOCKS = new Set(['minecraft:oak_planks','minecraft:spruce_planks','minecraft:birch_planks','minecraft:stone_bricks','minecraft:bricks','minecraft:cobblestone','minecraft:glass','minecraft:quartz_block','minecraft:deepslate_bricks','minecraft:oak_log','minecraft:white_concrete','minecraft:blue_concrete']);
const EFFECTS = new Set(['speed','strength','resistance','regeneration','fire_resistance','jump_boost','night_vision','invisibility','haste']);
const ENTITIES = new Set(['zombie','skeleton','cow','pig','sheep','horse','wolf','villager','iron_golem','spider']);
const MODES = new Set(['survival','creative','adventure','spectator']);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function getRconClient() {
  if (!process.env.RCON_PASSWORD) return null;
  if (rconClient) return rconClient;
  if (rconConnecting) return rconConnecting;
  rconConnecting = Rcon.connect({
    host: process.env.RCON_HOST || serverTarget.host,
    port: Number(process.env.RCON_PORT || 25575),
    password: process.env.RCON_PASSWORD
  });
  try {
    rconClient = await rconConnecting;
    rconClient.on('end', () => { rconClient = null; });
    return rconClient;
  } finally {
    rconConnecting = null;
  }
}
async function commandBot(command) {
  requireReadyBot();
  if (!String(command).startsWith('/')) throw new Error('Commande interne invalide.');
  if (process.env.RCON_PASSWORD) {
    const client = await getRconClient();
    return client.send(String(command).slice(1));
  }
  // Mode de compatibilité : sans RCON, Mineflayer envoie la commande dans le chat.
  bot.chat(command);
  return 'Commande envoyée via le chat Mineflayer (RCON non configuré).';
}
function getBuildOrigin(args) {
  const current = requireReadyBot();
  const p = current.entity.position;
  const x = args.x == null ? Math.floor(p.x) : Number(args.x);
  const y = args.y == null ? Math.floor(p.y) : Number(args.y);
  const z = args.z == null ? Math.floor(p.z) : Number(args.z);
  if (![x,y,z].every(Number.isInteger) || Math.abs(x)>30000000 || Math.abs(z)>30000000 || y < -64 || y > 300) throw new Error('Coordonnées de construction invalides.');
  return {x,y,z};
}
async function buildHouse(args = {}) {
  const p = getBuildOrigin(args);
  const width = Math.max(5, Math.min(12, Number(args.width) || 7));
  const depth = Math.max(5, Math.min(12, Number(args.depth) || 7));
  const height = Math.max(4, Math.min(8, Number(args.height) || 5));
  const material = String(args.material || 'minecraft:oak_planks');
  if (!BLOCKS.has(material)) throw new Error('Matériau non autorisé pour cette construction.');
  const x2=p.x+width-1, z2=p.z+depth-1, y2=p.y+height-1;
  const commands = [
    `/fill ${p.x} ${p.y} ${p.z} ${x2} ${p.y} ${z2} ${material}`,
    `/fill ${p.x} ${p.y+1} ${p.z} ${x2} ${y2-1} ${z2} ${material} hollow`,
    `/fill ${p.x} ${y2} ${p.z} ${x2} ${y2} ${z2} minecraft:stone_bricks`,
    `/fill ${p.x+Math.floor(width/2)} ${p.y+1} ${p.z} ${p.x+Math.floor(width/2)} ${p.y+2} ${p.z} minecraft:air`,
    `/fill ${p.x+1} ${p.y+2} ${p.z} ${p.x+2} ${p.y+3} ${p.z} minecraft:glass`
  ];
  for (const command of commands) { await commandBot(command); await delay(1100); }
  return `Maison construite près de X:${p.x} Y:${p.y} Z:${p.z} (${width}×${depth}×${height}).`;
}
async function fillArea(args = {}) {
  const p1=[args.x1,args.y1,args.z1].map(Number), p2=[args.x2,args.y2,args.z2].map(Number);
  if (![...p1,...p2].every(Number.isInteger)) throw new Error('Les six coordonnées doivent être des nombres entiers.');
  const sizes=p1.map((v,i)=>Math.abs(p2[i]-v)+1);
  if (sizes[0]>12 || sizes[1]>8 || sizes[2]>12 || sizes[0]*sizes[1]*sizes[2]>1000) throw new Error('Zone trop grande : limite 12×8×12 et 1000 blocs.');
  if (Math.min(p1[1],p2[1]) < -64 || Math.max(p1[1],p2[1]) > 320 || Math.abs(p1[0])>30000000 || Math.abs(p2[0])>30000000 || Math.abs(p1[2])>30000000 || Math.abs(p2[2])>30000000) throw new Error('Coordonnées hors limites.');
  const block=String(args.block || 'minecraft:stone_bricks');
  if (!BLOCKS.has(block)) throw new Error('Ce bloc n’est pas dans la liste autorisée.');
  await commandBot(`/fill ${p1.join(' ')} ${p2.join(' ')} ${block}`);
  return `Zone remplie avec ${block} (${sizes.join('×')} blocs maximum).`;
}
async function executeMinecraftAction(name, args = {}) {
  const current = requireReadyBot();
  if (name === 'minecraft_build_house') return buildHouse(args);
  if (name === 'minecraft_fill_area') return fillArea(args);
  if (name === 'minecraft_give_effect') {
    const player=String(args.player || '').trim(), effect=String(args.effect || ''), seconds=Math.max(1,Math.min(3600,Number(args.seconds)||60)), level=Math.max(0,Math.min(4,Number(args.level)||0));
    if (!/^[A-Za-z0-9_]{1,16}$/.test(player) || !EFFECTS.has(effect)) throw new Error('Joueur ou effet non autorisé.');
    await commandBot(`/effect give ${player} minecraft:${effect} ${seconds} ${level} true`);
    return `Effet ${effect} niveau ${level+1} appliqué à ${player} pendant ${seconds} secondes.`;
  }
  if (name === 'minecraft_set_gamemode') {
    const player=String(args.player || '').trim(), mode=String(args.mode || '');
    if (!/^[A-Za-z0-9_]{1,16}$/.test(player) || !MODES.has(mode)) throw new Error('Joueur ou mode invalide.');
    await commandBot(`/gamemode ${mode} ${player}`); return `${player} est maintenant en mode ${mode}.`;
  }
  if (name === 'minecraft_summon') {
    const entity=String(args.entity || '');
    if (!ENTITIES.has(entity)) throw new Error('Cette entité n’est pas autorisée.');
    const p=current.entity.position;
    await commandBot(`/summon minecraft:${entity} ${Math.floor(p.x)} ${Math.floor(p.y)} ${Math.floor(p.z)}`);
    return `Un(e) ${entity} a été invoqué(e) près du bot.`;
  }
  if (name === 'minecraft_set_time') {
    const time=args.time === 'night' ? 'night' : args.time === 'noon' ? 'noon' : 'day';
    await commandBot(`/time set ${time}`); return `Heure réglée sur ${time}.`;
  }
  if (name === 'minecraft_set_weather') {
    const weather=String(args.weather || '');
    if (!['clear','rain','thunder'].includes(weather)) throw new Error('Météo invalide.');
    await commandBot(`/weather ${weather} 600`); return `Météo réglée sur ${weather}.`;
  }
  if (name === 'minecraft_teleport_bot') {
    const {x,y,z}=args;
    const coords=[x,y,z].map(Number);
    if (!coords.every(Number.isInteger) || Math.abs(coords[0])>30000000 || Math.abs(coords[2])>30000000 || coords[1]<-64 || coords[1]>320) throw new Error('Coordonnées invalides.');
    await commandBot(`/tp ${current.username} ${coords.join(' ')}`); return `Téléportation demandée vers ${coords.join(' ')}.`;
  }
  throw new Error('Action Minecraft inconnue.');
}

const AI_TOOLS = [
  {type:'function',function:{name:'minecraft_build_house',description:'Construit une petite maison près du bot. À utiliser quand la personne demande de construire une maison ou un abri. Coordonnées facultatives : par défaut autour du bot.',parameters:{type:'object',properties:{x:{type:'integer',description:'Coordonnée X du coin de départ, facultative'},y:{type:'integer',description:'Coordonnée Y du sol, facultative'},z:{type:'integer',description:'Coordonnée Z du coin de départ, facultative'},width:{type:'integer',minimum:5,maximum:12},depth:{type:'integer',minimum:5,maximum:12},height:{type:'integer',minimum:4,maximum:8},material:{type:'string',enum:[...BLOCKS]}},required:[]}}},
  {type:'function',function:{name:'minecraft_fill_area',description:'Remplit une petite zone précise avec un bloc autorisé. N’utiliser que si les coordonnées sont fournies ou connues.',parameters:{type:'object',properties:{x1:{type:'integer'},y1:{type:'integer'},z1:{type:'integer'},x2:{type:'integer'},y2:{type:'integer'},z2:{type:'integer'},block:{type:'string',enum:[...BLOCKS]}},required:['x1','y1','z1','x2','y2','z2','block']}}},
  {type:'function',function:{name:'minecraft_give_effect',description:'Applique un effet de potion à un joueur nommé explicitement.',parameters:{type:'object',properties:{player:{type:'string'},effect:{type:'string',enum:[...EFFECTS]},seconds:{type:'integer',minimum:1,maximum:3600},level:{type:'integer',minimum:0,maximum:4}},required:['player','effect']}}},
  {type:'function',function:{name:'minecraft_set_gamemode',description:'Change le mode de jeu d’un joueur nommé explicitement.',parameters:{type:'object',properties:{player:{type:'string'},mode:{type:'string',enum:[...MODES]}},required:['player','mode']}}},
  {type:'function',function:{name:'minecraft_summon',description:'Invoque une entité autorisée près du bot.',parameters:{type:'object',properties:{entity:{type:'string',enum:[...ENTITIES]}},required:['entity']}}},
  {type:'function',function:{name:'minecraft_set_time',description:'Change l’heure du monde.',parameters:{type:'object',properties:{time:{type:'string',enum:['day','noon','night']}},required:['time']}}},
  {type:'function',function:{name:'minecraft_set_weather',description:'Change la météo du monde.',parameters:{type:'object',properties:{weather:{type:'string',enum:['clear','rain','thunder']}},required:['weather']}}},
  {type:'function',function:{name:'minecraft_teleport_bot',description:'Téléporte le bot à des coordonnées explicites.',parameters:{type:'object',properties:{x:{type:'integer'},y:{type:'integer'},z:{type:'integer'}},required:['x','y','z']}}}
];
async function runMinecraftAI(message, history = []) {
  if (!process.env.GROQ_API_KEY) throw new Error('Clé GROQ_API_KEY absente. Ajoute-la dans les variables du serveur.');
  const messages=[
    {role:'system',content:"Tu es Arkadium AI, assistant Minecraft francophone. Tu peux réellement agir sur le serveur avec les outils fournis : construire une maison, remplir une petite zone, donner un effet, changer le mode de jeu, invoquer quelques créatures, régler l’heure/la météo et téléporter le bot. Quand la demande implique clairement une action, utilise l’outil correspondant au lieu de simplement expliquer. Ne prétends jamais qu’une action a réussi si l’outil renvoie une erreur. Pour construire sans coordonnées, construis près du bot. Demande une précision si une information essentielle manque. Ne fais que les actions demandées, pas d’autres changements. Les commandes de construction sont limitées et les matériaux autorisés sont imposés par les outils. Réponds en français."},
    ...history.slice(-10),
    {role:'user',content:String(message).slice(0,1200)}
  ];
  for (let round=0; round<3; round++) {
    const response=await fetch(process.env.GROQ_API_URL || 'https://api.groq.com/openai/v1/chat/completions',{
      method:'POST',headers:{Authorization:`Bearer ${process.env.GROQ_API_KEY}`,'Content-Type':'application/json'},
      body:JSON.stringify({model:process.env.GROQ_MODEL || 'openai/gpt-oss-20b',temperature:0.2,max_tokens:500,messages,tools:AI_TOOLS,tool_choice:'auto'})
    });
    const data=await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(data.error?.message || `Erreur Groq HTTP ${response.status}`);
    const choice=data.choices?.[0]?.message;
    if (!choice) throw new Error('Réponse IA vide.');
    if (!choice.tool_calls?.length) return choice.content?.trim() || 'Je n’ai pas de réponse.';
    messages.push(choice);
    for (const call of choice.tool_calls) {
      let result;
      try {
        const args=JSON.parse(call.function.arguments || '{}');
        result=await executeMinecraftAction(call.function.name,args);
      } catch(error) { result=`Action impossible : ${error.message}`; }
      messages.push({role:'tool',tool_call_id:call.id,content:String(result)});
    }
  }
  return 'J’ai effectué les actions demandées. Dis-moi si tu veux autre chose.';
}

async function askMinecraftAI(playerName, message) {
  try {
    const history=playerHistory.get(playerName)||[];
    const answer=await runMinecraftAI(message,history);
    history.push({role:'user',content:message},{role:'assistant',content:answer});
    playerHistory.set(playerName,history.slice(-8));
    sendBotMessage(`@${playerName} ${answer}`.slice(0,250));
  } catch(error) {
    console.error('Erreur IA Minecraft:',error.message);
    if(bot&&state==='connected') sendBotMessage(`@${playerName} Je rencontre un problème : ${error.message}`.slice(0,250));
  }
}
function handlePlayerMessage(username, rawMessage) {
  if (!bot || username===bot.username) return;
  const message=rawMessage.trim(), lower=message.toLowerCase();
  if (lower==='!ia suis-moi'||lower==='!ia suis moi'||lower==='!arkadium suis-moi'||lower==='!arkadium suis moi') {
    try { followPlayer(username); sendBotMessage(`@${username} D'accord, je te suis !`); } catch(error) { sendBotMessage(`@${username} ${error.message}`); } return;
  }
  if (lower==='!ia stop'||lower==='!ia arrête'||lower==='!arkadium stop'||lower==='!arkadium arrête') {
    try { stopMovement(); sendBotMessage(`@${username} D'accord, je m'arrête.`); } catch(error) { sendBotMessage(`@${username} ${error.message}`); } return;
  }
  const goMatch=lower.match(/^!ia\s+va\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)$/);
  if(goMatch) { try { const result=gotoPosition(goMatch[1],goMatch[2],goMatch[3]); sendBotMessage(`@${username} ${result}`); } catch(error) { sendBotMessage(`@${username} ${error.message}`); } return; }
  const addressed=lower.startsWith('!ia ')||lower.startsWith('!arkadium ')||lower.includes('arkadiumai')||lower.includes('arkadium ai');
  if(!addressed) return;
  const now=Date.now(); if(now-(cooldowns.get(username)||0)<4500) return; cooldowns.set(username,now);
  const question=message.replace(/^!ia\s+/i,'').replace(/^!arkadium\s+/i,'').trim();
  if(!question) return sendBotMessage(`@${username} Écris !ia suivi de ta demande.`);
  const allowedAdmins=(process.env.MC_ADMIN_PLAYERS||'Lesaxolotls').split(',').map(name=>name.trim().toLowerCase()).filter(Boolean);
  if(!allowedAdmins.includes(username.toLowerCase())) {
    sendBotMessage(`@${username} Je peux discuter, mais seules les personnes autorisées peuvent me demander des actions Minecraft.`);
    return;
  }
  askMinecraftAI(username,question);
}
function startBot() {
  if(bot&&['connecting','connected'].includes(state)) return Promise.resolve('Le bot est déjà connecté ou en cours de connexion.');
  const {host,port}=serverTarget;
  const username=process.env.MC_USERNAME||'ArkadiumAI', auth=process.env.MC_AUTH||'offline';
  state='connecting'; lastError=null;
  return new Promise((resolve,reject)=>{
    let settled=false;
    const instance=mineflayer.createBot({host,port,username,auth,version:process.env.MC_VERSION||'1.21.11',hideErrors:false});
    bot=instance; instance.loadPlugin(pathfinder);
    const acknowledgeResourcePack=packet=>{
      try {
        const response={result:3}; if(packet?.uuid!==undefined) response.uuid=packet.uuid; else if(packet?.hash!==undefined) response.hash=packet.hash;
        instance._client.write('resource_pack_receive',response);
        setTimeout(()=>{ try { const loaded={result:0}; if(packet?.uuid!==undefined) loaded.uuid=packet.uuid; else if(packet?.hash!==undefined) loaded.hash=packet.hash; instance._client.write('resource_pack_receive',loaded); } catch(error) { console.warn('Accusé resource pack :',error.message); } },300);
      } catch(error) { console.error('Impossible d’accepter le resource pack :',error.message); }
    };
    instance._client.on('add_resource_pack',acknowledgeResourcePack);
    instance._client.on('resource_pack_send',acknowledgeResourcePack);
    const timeout=setTimeout(()=>{ if(!settled){settled=true;reject(new Error(`Connexion expirée vers Minecraft. Vérifie ${host}:${port}, le démarrage du serveur et la whitelist.`)); } },25000);
    instance.once('login',()=>{ state='connected'; lastError=null; if(!settled){settled=true;clearTimeout(timeout);resolve(`Connexion établie vers ${host}:${port}.`); } });
    instance.once('spawn',()=>{ if(!bot||bot!==instance)return; const movements=new Movements(instance); movements.canDig=false; instance.pathfinder.setMovements(movements); instance.chat('Salut ! Je suis ArkadiumAI. Écris !ia suivi de ta demande pour discuter, construire ou agir.'); });
    instance.on('chat',(player,message)=>handlePlayerMessage(player,message));
    instance.on('kicked',reason=>{ lastError=typeof reason==='string'?reason:JSON.stringify(reason); console.warn('Bot expulsé:',lastError); });
    instance.on('error',error=>{ lastError=error.message; console.error('Erreur Minecraft:',error.message); if(!settled){settled=true;clearTimeout(timeout);reject(error);} });
    instance.on('end',reason=>{ if(bot===instance)bot=null; state='disconnected'; if(reason)lastError=String(reason); clearTimeout(timeout); if(!settled){settled=true;reject(new Error(lastError||'Connexion Minecraft terminée.'));} });
  });
}
module.exports={
  startBot,stopBot,getBotStatus,sendBotMessage,followPlayer,gotoPosition,stopMovement,
  getServerTarget,setServerTarget,runMinecraftAI,executeMinecraftAction
};
