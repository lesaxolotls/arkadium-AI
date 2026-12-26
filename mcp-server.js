require('dotenv').config();

const crypto = require('crypto');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { z } = require('zod/v4');
const {
  getBotStatus,
  sendBotMessage,
  followPlayer,
  gotoPosition,
  stopMovement
} = require('./minecraft');

let lastMessageAt = 0;

function authorized(req) {
  const expected = process.env.MCP_AUTH_TOKEN;
  const header = req.headers.authorization || '';
  if (!expected || !header.startsWith('Bearer ')) return false;

  const supplied = Buffer.from(header.slice(7));
  const secret = Buffer.from(expected);
  return supplied.length === secret.length && crypto.timingSafeEqual(supplied, secret);
}

function textResult(message) {
  return { content: [{ type: 'text', text: String(message) }] };
}

function errorResult(error) {
  return { ...textResult(error.message || 'Erreur MCP inconnue.'), isError: true };
}

function createMcpServer() {
  const server = new McpServer({
    name: 'arkadium-ai-minecraft',
    version: '1.0.0'
  });

  server.registerTool(
    'minecraft_status',
    {
      description: 'Consulte le statut de connexion, la position et la dimension du bot ArkadiumAI.',
      inputSchema: {}
    },
    async () => textResult(JSON.stringify(getBotStatus(), null, 2))
  );

  server.registerTool(
    'minecraft_players',
    {
      description: 'Affiche les pseudos des joueurs actuellement visibles par le bot Minecraft.',
      inputSchema: {}
    },
    async () => {
      const status = getBotStatus();
      return textResult(status.connected
        ? (status.players.length ? status.players.join(', ') : 'Aucun autre joueur détecté.')
        : 'Le bot Minecraft est déconnecté.');
    }
  );

  server.registerTool(
    'minecraft_send_message',
    {
      description: 'Envoie un message ordinaire dans le chat du serveur Minecraft. N’envoie pas de commande slash.',
      inputSchema: {
        message: z.string().trim().min(1).max(180).describe('Texte à envoyer dans le chat Minecraft.')
      }
    },
    async ({ message }) => {
      try {
        const clean = message.replace(/[\r\n\u0000-\u001f]/g, ' ').trim();
        if (!clean) throw new Error('Le message est vide.');
        if (clean.startsWith('/')) throw new Error('Les commandes Minecraft commençant par / sont interdites via MCP.');
        if (Date.now() - lastMessageAt < 1500) throw new Error('Attends un instant avant d’envoyer un autre message.');
        sendBotMessage(clean);
        lastMessageAt = Date.now();
        return textResult('Message envoyé dans le chat Minecraft.');
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    'minecraft_follow_player',
    {
      description: 'Demande au bot de suivre un joueur connecté et visible.',
      inputSchema: {
        player: z.string().trim().min(1).max(16).describe('Pseudo exact du joueur.')
      }
    },
    async ({ player }) => {
      try { return textResult(followPlayer(player)); }
      catch (error) { return errorResult(error); }
    }
  );

  server.registerTool(
    'minecraft_move_to',
    {
      description: 'Déplace le bot vers des coordonnées Minecraft X, Y, Z.',
      inputSchema: {
        x: z.number().finite().min(-30000000).max(30000000),
        y: z.number().finite().min(-64).max(320),
        z: z.number().finite().min(-30000000).max(30000000)
      }
    },
    async ({ x, y, z }) => {
      try { return textResult(gotoPosition(x, y, z)); }
      catch (error) { return errorResult(error); }
    }
  );

  server.registerTool(
    'minecraft_stop',
    {
      description: 'Arrête le déplacement actuel du bot Minecraft.',
      inputSchema: {}
    },
    async () => {
      try { return textResult(stopMovement()); }
      catch (error) { return errorResult(error); }
    }
  );

  return server;
}

async function handleMcpPost(req, res) {
  if (!process.env.MCP_AUTH_TOKEN) {
    return res.status(503).json({ error: 'Serveur MCP désactivé : configure MCP_AUTH_TOKEN.' });
  }
  if (!authorized(req)) {
    res.set('WWW-Authenticate', 'Bearer');
    return res.status(401).json({ error: 'Jeton MCP manquant ou invalide.' });
  }

  const server = createMcpServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    res.on('close', () => {
      transport.close();
      server.close();
    });
  } catch (error) {
    console.error('Erreur serveur MCP:', error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Erreur interne du serveur MCP.' },
        id: null
      });
    }
    try { await transport.close(); } catch {}
    try { await server.close(); } catch {}
  }
}

function handleMcpMethodNotAllowed(_req, res) {
  res.set('Allow', 'POST');
  res.status(405).json({ error: 'Utilise POST sur /mcp.' });
}

module.exports = { handleMcpPost, handleMcpMethodNotAllowed };
