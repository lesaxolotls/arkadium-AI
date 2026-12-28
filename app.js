const $ = id => document.getElementById(id);
const micBtn=$('micBtn'),sendBtn=$('sendBtn'),textInput=$('textInput'),transcription=$('transcription'),chat=$('chat');
const clearBtn=$('clearBtn'),connectBtn=$('connectBtn'),disconnectBtn=$('disconnectBtn'),botState=$('botState'),botDot=$('botDot');
const statusDot=$('statusDot'),aiStatus=$('aiStatus'),followPlayerInput=$('followPlayer'),followBtn=$('followBtn');
const coordX=$('coordX'),coordY=$('coordY'),coordZ=$('coordZ'),goBtn=$('goBtn'),stopMoveBtn=$('stopMoveBtn');
const botPosition=$('botPosition'),movementStatus=$('movementStatus'),playerList=$('playerList'),playerCount=$('playerCount');
const serverMessage=$('serverMessage'),sendServerMessageBtn=$('sendServerMessageBtn');
const serverHost=$('serverHost'),serverPort=$('serverPort'),adminToken=$('adminToken');
let recognition=null,listening=false,sending=false;
function addMessage(type,text){
  const welcome=chat.querySelector('.welcome');if(welcome)welcome.remove();
  const row=document.createElement('div');row.className='message '+type;
  const bubble=document.createElement('div');bubble.className='bubble';bubble.textContent=text;
  row.appendChild(bubble);chat.appendChild(row);chat.scrollTop=chat.scrollHeight;
}
function token(){return localStorage.getItem('arkadiumAdminToken')||'';}
async function api(url,body){
  const headers={};if(body!==undefined)headers['Content-Type']='application/json';
  if(token())headers.Authorization='Bearer '+token();
  const response=await fetch(url,{method:body!==undefined?'POST':'GET',headers,body:body!==undefined?JSON.stringify(body):undefined});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok===false)throw new Error(data.error||'Erreur serveur');
  return data;
}
async function refreshStatus(){
  try{
    const data=await api('/api/status'),connected=data.bot.connected,players=Array.isArray(data.bot.players)?data.bot.players:[];
    playerCount.textContent=String(players.length);playerList.textContent=players.length?players.join(' · '):'Aucun autre joueur connecté';
    botState.textContent=connected?'Connecté : '+data.bot.username:data.bot.state==='connecting'?'Connexion en cours…':'Déconnecté';
    botDot.classList.toggle('online',connected);statusDot.classList.toggle('online',true);
    connectBtn.disabled=connected||data.bot.state==='connecting';disconnectBtn.disabled=!connected&&data.bot.state!=='connecting';
    serverHost.value=serverHost.value||data.server.host;serverPort.value=serverPort.value||data.server.port;
    $('serverAddress').textContent=data.server.host+':'+data.server.port;
    aiStatus.textContent=!data.aiConfigured?'Clé Groq à configurer':!data.adminConfigured?'Configure ADMIN_TOKEN dans les variables du site':token()?'IA prête • commandes protégées':'Entre le code administrateur';
    if(data.bot.position){const p=data.bot.position;botPosition.textContent=\`X \${p.x} · Y \${p.y} · Z \${p.z}\`;}else botPosition.textContent='Inconnue';
    const ready=connected&&Boolean(data.bot.position);
    followBtn.disabled=!ready;goBtn.disabled=!ready;stopMoveBtn.disabled=!ready;sendServerMessageBtn.disabled=!connected;
    if(data.bot.error&&!connected)botState.title=data.bot.error;
  }catch(error){botState.textContent='Backend non démarré';botDot.classList.remove('online');connectBtn.disabled=true;followBtn.disabled=true;goBtn.disabled=true;stopMoveBtn.disabled=true;sendServerMessageBtn.disabled=true;playerList.textContent='Backend indisponible';playerCount.textContent='0';aiStatus.textContent='Lance le backend Node.js';}
}
async function runMovement(url,body){
  movementStatus.textContent='Commande envoyée…';followBtn.disabled=true;goBtn.disabled=true;stopMoveBtn.disabled=true;
  try{const data=await api(url,body);movementStatus.textContent=data.message||'Commande effectuée.';}
  catch(error){movementStatus.textContent='Erreur : '+error.message;}
  finally{await refreshStatus();}
}
followBtn.addEventListener('click',()=>{const player=followPlayerInput.value.trim();if(!player){movementStatus.textContent='Entre le pseudo du joueur à suivre.';return;}runMovement('/api/bot/follow',{player});});
goBtn.addEventListener('click',()=>{if([coordX.value,coordY.value,coordZ.value].some(v=>v.trim()==='')){movementStatus.textContent='Renseigne X, Y et Z.';return;}runMovement('/api/bot/move',{x:Number(coordX.value),y:Number(coordY.value),z:Number(coordZ.value)});});
stopMoveBtn.addEventListener('click',()=>runMovement('/api/bot/stop',{}));
$('saveTokenBtn').addEventListener('click',()=>{const value=adminToken.value.trim();if(!value){movementStatus.textContent='Entre le code administrateur.';return;}localStorage.setItem('arkadiumAdminToken',value);adminToken.value='';movementStatus.textContent='Code enregistré dans ce navigateur.';refreshStatus();});
adminToken.value='';
$('saveServerBtn').addEventListener('click',async()=>{
  try{const data=await api('/api/server/config',{host:serverHost.value.trim(),port:Number(serverPort.value)});movementStatus.textContent=data.message;await refreshStatus();}
  catch(error){movementStatus.textContent='Erreur : '+error.message;}
});
async function sendMinecraftMessage(){
  const message=serverMessage.value.trim();if(!message){movementStatus.textContent='Écris un message à envoyer.';return;}
  sendServerMessageBtn.disabled=true;
  try{const data=await api('/api/bot/say',{message});movementStatus.textContent=data.message||'Message envoyé.';serverMessage.value='';}
  catch(error){movementStatus.textContent='Erreur : '+error.message;}
  finally{await refreshStatus();}
}
sendServerMessageBtn.addEventListener('click',sendMinecraftMessage);
serverMessage.addEventListener('keydown',event=>{if(event.key==='Enter')sendMinecraftMessage();});
connectBtn.addEventListener('click',async()=>{
  connectBtn.disabled=true;botState.textContent='Connexion en cours…';
  try{const data=await api('/api/bot/connect',{});addMessage('ai',data.message);}
  catch(error){addMessage('ai','Connexion impossible : '+error.message);}
  await refreshStatus();
});
disconnectBtn.addEventListener('click',async()=>{
  try{await api('/api/bot/disconnect',{});addMessage('ai','Déconnexion demandée.');}
  catch(error){addMessage('ai',error.message);}
  await refreshStatus();
});
async function sendMessage(){
  const message=textInput.value.trim();if(!message||sending)return;
  sending=true;addMessage('user',message);textInput.value='';transcription.textContent='Arkadium AI réfléchit…';
  try{const data=await api('/api/chat',{message});addMessage('ai',data.answer);speak(data.answer);transcription.textContent='Réponse terminée';}
  catch(error){addMessage('ai','Je ne peux pas effectuer cette demande : '+error.message);transcription.textContent='Erreur';}
  finally{sending=false;}
}
sendBtn.addEventListener('click',sendMessage);
textInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();sendMessage();}});
function speak(text){
  if(!('speechSynthesis'in window))return;window.speechSynthesis.cancel();
  const utterance=new SpeechSynthesisUtterance(text);utterance.lang='fr-FR';utterance.rate=1;utterance.pitch=1;
  utterance.onstart=()=>{aiStatus.textContent='Arkadium AI parle…';};utterance.onend=()=>{aiStatus.textContent='Assistant prêt';};
  window.speechSynthesis.speak(utterance);
}
clearBtn.addEventListener('click',()=>{
  chat.innerHTML='<section class="welcome"><div class="robot">🤖</div><h2>Bonjour 👋</h2><p>Je suis <strong>Arkadium AI</strong>.<br>Je peux discuter, construire et effectuer des actions sur ton serveur Minecraft.</p><div class="welcome-hint">Exemple : « Construis-moi une petite base en pierre avec des fenêtres. »</div></section>';
  transcription.textContent='Prêt à discuter';window.speechSynthesis?.cancel();
});
const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
if(SpeechRecognition){
  recognition=new SpeechRecognition();recognition.lang='fr-FR';recognition.continuous=false;recognition.interimResults=true;
  recognition.onstart=()=>{listening=true;micBtn.classList.add('listening');micBtn.textContent='⏹️';transcription.textContent='Je t’écoute…';};
  recognition.onresult=event=>{
    let finalText='',interim='';
    for(let i=event.resultIndex;i<event.results.length;i++){if(event.results[i].isFinal)finalText+=event.results[i][0].transcript;else interim+=event.results[i][0].transcript;}
    transcription.textContent=finalText||interim||'Je t’écoute…';if(finalText){textInput.value=finalText;sendMessage();}
  };
  recognition.onerror=event=>{transcription.textContent='Erreur microphone : '+event.error;};
  recognition.onend=()=>{listening=false;micBtn.classList.remove('listening');micBtn.textContent='🎙️';};
  micBtn.addEventListener('click',()=>{if(listening)recognition.stop();else{try{recognition.start();}catch(error){console.error(error);}}});
}else{micBtn.disabled=true;micBtn.title='Reconnaissance vocale indisponible dans ce navigateur';}
refreshStatus();setInterval(refreshStatus,2500);
