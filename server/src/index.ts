import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { v4 as uuid } from 'uuid';
import { ITEM_LIST } from './configs/items.js';
import { TRAIT_LIST } from './configs/traits.js';
import { RECIPES } from './configs/recipes.js';
import { ISLAND_LIST } from './configs/islands.js';
import { ABILITY_LIST } from './configs/abilities.js';
import { STARTER_PATHS, STARTER_SKINS } from './configs/starters.js';
import { STAT_LIST } from './configs/stats.js';
import { AUTOFARM_TARGETS, sanitizeAutoFarm } from './configs/autofarm.js';
import {
  getCharacterState,
  getInventory,
  loginUser,
  registerUser,
  verifyToken,
  type AuthPayload,
} from './modules/auth/authService.js';
import { craftRecipe, equipItem, repairItem, useConsumableItem } from './modules/crafting/craftService.js';
import {
  buyMarketListing,
  cancelMarketListing,
  createMarketListing,
  listMarketItems,
  listTradeOffers,
  respondP2PTradeOffer,
  sendP2PTradeOffer,
} from './modules/market/marketService.js';
import { equipSkin, getShopState, purchasePackage } from './modules/shop/shopService.js';
import { claimQuestReward, getQuestProgress } from './configs/quests.js';
import { learnAbilities, resetAbilities } from './modules/character/abilityService.js';
import { allocateStats, resetStats } from './modules/character/statService.js';
import { WorldManager } from './modules/world/worldManager.js';
import type { ChatMessage } from '../../shared/src/types.js';

const PORT = Number(process.env.PORT || 3001);
const app = express();
app.use(cors());
app.use(express.json());

const httpServer = http.createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: { origin: '*' },
});

const world = new WorldManager(io);
const recentChat: ChatMessage[] = [
  {
    id: uuid(),
    channel: 'system',
    senderName: 'System',
    text: 'ยินดีต้อนรับสู่ Primalia Online (v1.0)! กดปุ่ม Auto เพื่อเริ่มฟาร์ม หรือเปิดตลาดกลางเพื่อซื้อขายกับผู้เล่นอื่น',
    timestamp: Date.now(),
  },
];

// Auth middleware
interface AuthedReq extends express.Request {
  auth?: AuthPayload;
}

function requireAuth(req: AuthedReq, res: express.Response, next: express.NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : '';
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'กรุณาเข้าสู่ระบบใหม่' });
    return;
  }
  req.auth = payload;
  next();
}

// === PUBLIC CONFIGS & AUTH ===
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, version: '1.0.0' });
});

app.get('/api/configs', (_req, res) => {
  res.json({
    items: ITEM_LIST,
    traits: TRAIT_LIST,
    recipes: RECIPES,
    islands: ISLAND_LIST,
    autoFarmTargets: AUTOFARM_TARGETS,
    stats: STAT_LIST,
    abilities: ABILITY_LIST,
    starters: { skins: STARTER_SKINS, paths: STARTER_PATHS },
  });
});

app.post('/api/auth/register', (req, res) => {
  try {
    const { username, password, characterName, skin, path } = req.body || {};
    const result = registerUser(String(username || ''), String(password || ''), {
      name: characterName ? String(characterName) : undefined,
      skin: String(skin || ''),
      path: String(path || ''),
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { username, password } = req.body || {};
    const result = loginUser(String(username || ''), String(password || ''));
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// === PLAYER STATE ===
app.get('/api/me', requireAuth, (req: AuthedReq, res) => {
  try {
    const { userId, characterId } = req.auth!;
    res.json({
      character: getCharacterState(characterId),
      inventory: getInventory(characterId),
      shop: getShopState(userId),
      tradeOffers: listTradeOffers(characterId),
      quests: getQuestProgress(characterId),
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// === QUESTS ===
app.get('/api/quests', requireAuth, (req: AuthedReq, res) => {
  res.json({ quests: getQuestProgress(req.auth!.characterId) });
});

app.post('/api/quests/claim', requireAuth, (req: AuthedReq, res) => {
  try {
    const { questId } = req.body || {};
    const result = claimQuestReward(req.auth!.userId, req.auth!.characterId, String(questId || ''));
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// === STAT POINTS ===
app.post('/api/stats/allocate', requireAuth, (req: AuthedReq, res) => {
  try {
    const { adds } = req.body || {};
    const result = allocateStats(req.auth!.characterId, adds && typeof adds === 'object' ? adds : {});
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/stats/reset', requireAuth, (req: AuthedReq, res) => {
  try {
    const result = resetStats(req.auth!.characterId);
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// === ABILITIES ===
app.post('/api/abilities/learn', requireAuth, (req: AuthedReq, res) => {
  try {
    const { adds } = req.body || {};
    const result = learnAbilities(req.auth!.characterId, adds && typeof adds === 'object' ? adds : {});
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/abilities/reset', requireAuth, (req: AuthedReq, res) => {
  try {
    const result = resetAbilities(req.auth!.characterId);
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// === CRAFTING & INVENTORY ===
app.post('/api/craft', requireAuth, (req: AuthedReq, res) => {
  try {
    const { recipeId } = req.body || {};
    const result = craftRecipe(req.auth!.characterId, String(recipeId || ''));
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/inventory/equip', requireAuth, (req: AuthedReq, res) => {
  try {
    const { uid } = req.body || {};
    const result = equipItem(req.auth!.characterId, String(uid || ''));
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/inventory/use', requireAuth, (req: AuthedReq, res) => {
  try {
    const { uid } = req.body || {};
    const result = useConsumableItem(req.auth!.characterId, String(uid || ''));
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/inventory/repair', requireAuth, (req: AuthedReq, res) => {
  try {
    const { uid } = req.body || {};
    const result = repairItem(req.auth!.characterId, String(uid || ''));
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// === MARKETPLACE (AUCTION HOUSE) & P2P TRADE ===
app.get('/api/market', requireAuth, (req: AuthedReq, res) => {
  const search = req.query.search ? String(req.query.search) : undefined;
  const category = req.query.category ? String(req.query.category) : undefined;
  res.json({ listings: listMarketItems(search, category) });
});

app.post('/api/market/list', requireAuth, (req: AuthedReq, res) => {
  try {
    const { uid, priceShells } = req.body || {};
    const result = createMarketListing(req.auth!.characterId, String(uid || ''), Number(priceShells));
    io.emit('market:updated');
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/market/buy', requireAuth, (req: AuthedReq, res) => {
  try {
    const { listingId } = req.body || {};
    const result = buyMarketListing(req.auth!.characterId, String(listingId || ''));
    world.syncCharacterFromDb(req.auth!.characterId);
    io.emit('market:updated');
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/market/cancel', requireAuth, (req: AuthedReq, res) => {
  try {
    const { listingId } = req.body || {};
    const result = cancelMarketListing(req.auth!.characterId, String(listingId || ''));
    io.emit('market:updated');
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/trade/offers', requireAuth, (req: AuthedReq, res) => {
  res.json({ offers: listTradeOffers(req.auth!.characterId) });
});

app.post('/api/trade/send', requireAuth, (req: AuthedReq, res) => {
  try {
    const { targetName, itemUid, requestShells } = req.body || {};
    const result = sendP2PTradeOffer(req.auth!.characterId, String(targetName || ''), String(itemUid || ''), Number(requestShells || 0));
    io.emit('trade:updated');
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/trade/respond', requireAuth, (req: AuthedReq, res) => {
  try {
    const { offerId, accept } = req.body || {};
    const result = respondP2PTradeOffer(req.auth!.characterId, String(offerId || ''), Boolean(accept));
    io.emit('trade:updated');
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// === CASH SHOP & TOP-UP PACKS ===
app.get('/api/shop', requireAuth, (req: AuthedReq, res) => {
  res.json(getShopState(req.auth!.userId));
});

app.post('/api/shop/purchase', requireAuth, (req: AuthedReq, res) => {
  try {
    const { packageId } = req.body || {};
    const result = purchasePackage(req.auth!.userId, req.auth!.characterId, String(packageId || ''));
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/shop/equip-skin', requireAuth, (req: AuthedReq, res) => {
  try {
    const { skinId } = req.body || {};
    const result = equipSkin(req.auth!.userId, req.auth!.characterId, String(skinId || ''));
    world.syncCharacterFromDb(req.auth!.characterId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// === SOCKET.IO REAL-TIME GAMEPLAY ===
io.use((socket, next) => {
  const token = String(socket.handshake.auth?.token || '');
  const payload = verifyToken(token);
  if (!payload) {
    next(new Error('Unauthorized'));
    return;
  }
  // A signed token can outlive its character (e.g. after a database reset)
  try {
    getCharacterState(payload.characterId);
  } catch (err: any) {
    next(err);
    return;
  }
  (socket as any).auth = payload;
  next();
});

io.on('connection', (socket) => {
  const auth = (socket as any).auth as AuthPayload;

  // Payloads come straight from the browser: a missing or malformed one must never take the server down
  const on = (event: string, handler: (payload: any) => void) => {
    socket.on(event, (payload: unknown) => {
      try {
        handler(payload && typeof payload === 'object' ? payload : {});
      } catch (err: any) {
        socket.emit('world:error', err.message);
      }
    });
  };

  // One live connection per character: the newest tab takes over from the previous one
  const previousSocketId = world.getSocketIdForPlayer(auth.characterId);
  if (previousSocketId) {
    const previous = io.sockets.sockets.get(previousSocketId);
    previous?.emit('session:replaced');
    world.leavePlayer(previousSocketId);
    previous?.disconnect();
  }

  const snapshot = world.joinPlayer(socket.id, auth.characterId);
  const roomKey = world.getRoomKeyForPlayer(auth.characterId)!;
  socket.join(roomKey);

  socket.emit('world:snapshot', snapshot);
  socket.emit('chat:history', recentChat);
  socket.emit('ability:cooldowns', world.getCooldowns(auth.characterId));

  on('player:move', ({ x, y, direct }: { x: number; y: number; direct?: boolean }) => {
    world.setMoveTarget(auth.characterId, Number(x), Number(y), direct === true);
  });

  on('player:interact', ({ targetType, targetId, repeat }: { targetType: 'resource' | 'mob'; targetId: string; repeat?: boolean }) => {
    world.interactTarget(auth.characterId, targetType, targetId, repeat === true);
  });

  on('player:ability', ({ id }: { id: string }) => {
    world.useAbility(auth.characterId, String(id || ''));
  });

  on('player:autofarm', (config) => {
    const updated = world.updateAutoFarm(auth.characterId, sanitizeAutoFarm(config));
    socket.emit('player:update', {
      character: updated,
      inventory: getInventory(auth.characterId),
    });
  });

  on('player:travel', ({ islandId }: { islandId: string }) => {
    const oldRoom = world.getRoomKeyForPlayer(auth.characterId);
    const res = world.travelToIsland(auth.characterId, String(islandId || ''));
    if (oldRoom) socket.leave(oldRoom);
    socket.join(res.roomKey);
    socket.emit('world:snapshot', res.snapshot);
    socket.emit('player:update', {
      character: res.character,
      inventory: getInventory(auth.characterId),
    });
  });

  on('player:build', ({ itemUid, x, y }: { itemUid: string; x: number; y: number }) => {
    const res = world.placeStructure(auth.characterId, itemUid, Number(x), Number(y));
    socket.emit('world:snapshot', res.snapshot);
    socket.emit('player:update', {
      character: res.character,
      inventory: res.inventory,
    });
  });

  on('chat:send', ({ channel, text }: { channel: 'global' | 'trade'; text: string }) => {
    const clean = String(text || '').trim().slice(0, 200);
    if (!clean) return;
    const char = getCharacterState(auth.characterId);
    const msg: ChatMessage = {
      id: uuid(),
      channel: channel === 'trade' ? 'trade' : 'global',
      senderName: char.name,
      text: clean,
      timestamp: Date.now(),
    };
    recentChat.push(msg);
    if (recentChat.length > 50) recentChat.shift();
    io.emit('chat:message', msg);
  });

  socket.on('disconnect', () => {
    world.leavePlayer(socket.id);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Primalia Online Server running on http://localhost:${PORT}`);
});
