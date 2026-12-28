require('dotenv').config();
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { handleMcpPost, handleMcpMethodNotAllowed } = require('./mcp-server');
const {
  startBot, stopBot, getBotStatus, sendBotMessage,
  followPlayer, gotoPosition, stopMovement, getServerTarget,
  setServerTarget, runMinecraftAI
} = require('./minecraft');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
app.use(express.json({ limit: '20kb' }));
function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected) return res.status(503).json({ ok:false, error:'Configure ADMIN_TOKEN dans les variables d’environnement avant d’utiliser les commandes.' });
  const header = req.headers.authorization || '';
  const supplied = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
  const secret = Buffer.from(expected);
  if (!supplied.length || supplied.length !== secret.length || !crypto.timingSafeEqual(supplied, secret)) {
    return res.status(401).json({ ok:false, error:'Code administrateur incorrect ou manquant.' });
  }
  next();
}

// API MCP distante, protégée par son propre jeton Bearer.
app.post('/mcp', handleMcpPost);
app.get('/mcp', handleMcpMethodNotAllowed);
app.delete('/mcp', handleMcpMethodNotAllowed);
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.static(__dirname));

const conversation = [];
const MAX_HISTORY = 12;
app.get('/api/status', (_req,res) => {
  res.json({
    ok:true, aiConfigured:Boolean(process.env.GROQ_API_KEY),
    adminConfigured:Boolean(process.env.ADMIN_TOKEN),
    bot:getBotStatus(), server:{...getServerTarget(),version:process.env.MC_VERSION||'1.21.11'}
  });
});
app.post('/api/server/config', requireAdmin, (req,res) => {
  try {
    if (getBotStatus().connected || getBotStatus().state === 'connecting') throw new Error('Déconnecte le bot avant de changer de serveur.');
    const server=setServerTarget(req.body?.host,req.body?.port);
    res.json({ok:true,message:\`Serveur cible enregistré : \${server.host}:\${server.port}\`,server});
  } catch(error) { res.status(400).json({ok:false,error:error.message}); }
});
app.post('/api/bot/connect', requireAdmin, async (_req,res) => {
  try { const result=await startBot(); res.json({ok:true,message:result}); }
  catch(error) { res.status(400).json({ok:false,error:error.message}); }
});
app.post('/api/bot/disconnect', requireAdmin, (_req,res) => { stopBot(); res.json({ok:true,message:'Déconnexion demandée.'}); });
app.post('/api/bot/say', requireAdmin, (req,res) => {
  const message=String(req.body?.message||'').trim().slice(0,180);
  if(!message)return res.status(400).json({ok:false,error:'Message vide.'});
  try { sendBotMessage(message); res.json({ok:true,message:'Message envoyé dans le chat Minecraft.'}); }
  catch(error) { res.status(400).json({ok:false,error:error.message}); }
});
app.post('/api/bot/follow', requireAdmin, (req,res) => {
  try { res.json({ok:true,message:followPlayer(String(req.body?.player||'').trim())}); }
  catch(error) { res.status(400).json({ok:false,error:error.message}); }
});
app.post('/api/bot/move', requireAdmin, (req,res) => {
  try { const {x,y,z}=req.body||{}; res.json({ok:true,message:gotoPosition(x,y,z)}); }
  catch(error) { res.status(400).json({ok:false,error:error.message}); }
});
app.post('/api/bot/stop', requireAdmin, (_req,res) => {
  try { res.json({ok:true,message:stopMovement()}); }
  catch(error) { res.status(400).json({ok:false,error:error.message}); }
});
app.post('/api/chat', requireAdmin, async (req,res) => {
  const message=String(req.body?.message||'').trim().slice(0,1200);
  if(!message)return res.status(400).json({ok:false,error:'Message vide.'});
  try {
    const answer=await runMinecraftAI(message,conversation);
    conversation.push({role:'user',content:message},{role:'assistant',content:answer});
    while(conversation.length>MAX_HISTORY)conversation.shift();
    res.json({ok:true,answer});
  } catch(error) { res.status(503).json({ok:false,error:error.message}); }
});
app.get('/health',(_req,res)=>res.json({ok:true,service:'Arkadium AI'}));
app.listen(PORT,HOST,()=>{
  const server=getServerTarget();
  console.log(\`Arkadium AI disponible sur le port \${PORT}\`);
  console.log(\`Minecraft cible : \${server.host}:\${server.port}\`);
});
