import React, { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Bot,
  Crown,
  Hammer,
  LogOut,
  Map,
  Moon,
  Send,
  ShoppingBag,
  Store,
  Sun,
  Sunrise,
} from 'lucide-react';
import { apiRequest, getStoredToken, setStoredToken } from './api';
import { WorldCanvas } from './game/WorldCanvas';
import { AuthScreen } from './ui/AuthScreen';
import { GamePanels, type ActivePanel } from './ui/GamePanels';
import type {
  AutoFarmConfig,
  CharacterState,
  ChatMessage,
  FloatingTextEvent,
  InventoryItem,
  IslandDef,
  ItemDef,
  MarketListing,
  P2PTradeOffer,
  QuestProgress,
  RecipeDef,
  ShopPackage,
  TraitDef,
  WorldActionEvent,
  WorldSnapshot,
} from '../../shared/src/types';

export function App() {
  const [token, setToken] = useState<string | null>(getStoredToken());
  const [character, setCharacter] = useState<CharacterState | null>(null);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [snapshot, setSnapshot] = useState<WorldSnapshot | null>(null);
  const [floatingEvents, setFloatingEvents] = useState<FloatingTextEvent[]>([]);
  const [actionEvents, setActionEvents] = useState<WorldActionEvent[]>([]);

  // Static data-driven configs from server
  const [items, setItems] = useState<ItemDef[]>([]);
  const [traits, setTraits] = useState<TraitDef[]>([]);
  const [recipes, setRecipes] = useState<RecipeDef[]>([]);
  const [islands, setIslands] = useState<IslandDef[]>([]);

  // Dynamic panels
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  const [marketListings, setMarketListings] = useState<MarketListing[]>([]);
  const [tradeOffers, setTradeOffers] = useState<P2PTradeOffer[]>([]);
  const [quests, setQuests] = useState<QuestProgress[]>([]);
  const [shopState, setShopState] = useState<{
    packages: ShopPackage[];
    purchasedOneTime: string[];
    unlockedSkins: string[];
  } | null>(null);

  const [buildItemUid, setBuildItemUid] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatChannel, setChatChannel] = useState<'global' | 'trade'>('global');
  const [toast, setToast] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);

  const itemsMap = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);
  const traitsMap = useMemo(() => Object.fromEntries(traits.map((t) => [t.id, t])), [traits]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  };

  // Load configs once
  useEffect(() => {
    apiRequest<{ items: ItemDef[]; traits: TraitDef[]; recipes: RecipeDef[]; islands: IslandDef[] }>('/configs')
      .then((cfg) => {
        setItems(cfg.items);
        setTraits(cfg.traits);
        setRecipes(cfg.recipes);
        setIslands(cfg.islands);
      })
      .catch(() => {});
  }, []);

  // Connect socket + hydrate player when logged in
  useEffect(() => {
    if (!token) return;

    let cancelled = false;
    apiRequest<{
      character: CharacterState;
      inventory: InventoryItem[];
      shop: any;
      tradeOffers: P2PTradeOffer[];
      quests: QuestProgress[];
    }>('/me')
      .then((res) => {
        if (cancelled) return;
        setCharacter(res.character);
        setInventory(res.inventory);
        setShopState(res.shop);
        setTradeOffers(res.tradeOffers);
        setQuests(res.quests || []);
      })
      .catch(() => {
        setStoredToken(null);
        setToken(null);
      });

    const socket = io('/', { auth: { token } });
    socketRef.current = socket;

    socket.on('world:snapshot', (snap: WorldSnapshot) => {
      setSnapshot(snap);
    });
    socket.on('player:update', (data: { character: CharacterState; inventory: InventoryItem[] }) => {
      setCharacter(data.character);
      setInventory(data.inventory);
      apiRequest<{ quests: QuestProgress[] }>('/quests')
        .then((r) => setQuests(r.quests))
        .catch(() => {});
    });
    socket.on('world:floatingText', (ev: FloatingTextEvent) => {
      setFloatingEvents([ev]);
    });
    socket.on('world:action', (ev: WorldActionEvent) => {
      setActionEvents([ev]);
    });
    socket.on('world:error', (msg: string) => showToast(msg));
    socket.on('chat:history', (msgs: ChatMessage[]) => setChatMessages(msgs));
    socket.on('chat:message', (msg: ChatMessage) => {
      setChatMessages((prev) => [...prev.slice(-49), msg]);
    });
    socket.on('market:updated', () => {
      apiRequest<{ listings: MarketListing[] }>('/market').then((r) => setMarketListings(r.listings)).catch(() => {});
    });
    socket.on('trade:updated', () => {
      apiRequest<{ offers: P2PTradeOffer[] }>('/trade/offers').then((r) => setTradeOffers(r.offers)).catch(() => {});
    });

    return () => {
      cancelled = true;
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token]);

  const openPanel = async (panel: ActivePanel) => {
    setActivePanel(panel);
    if (panel === 'market') {
      try {
        const [m, t] = await Promise.all([
          apiRequest<{ listings: MarketListing[] }>('/market'),
          apiRequest<{ offers: P2PTradeOffer[] }>('/trade/offers'),
        ]);
        setMarketListings(m.listings);
        setTradeOffers(t.offers);
      } catch {
        // ignore
      }
    } else if (panel === 'shop') {
      apiRequest<any>('/shop').then(setShopState).catch(() => {});
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    socketRef.current?.emit('chat:send', { channel: chatChannel, text: chatInput });
    setChatInput('');
  };

  if (!token || !character) {
    return (
      <AuthScreen
        onSuccess={(data) => {
          setCharacter(data.character);
          setInventory(data.inventory);
          setToken(data.token);
        }}
      />
    );
  }

  const isVip = Boolean(character.vipExpireAt && character.vipExpireAt > Date.now());
  const dayPhase = snapshot?.dayPhase || 'day';

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#120f0c]">
      {/* 2.5D PixiJS World */}
      <WorldCanvas
        snapshot={snapshot}
        selfCharId={character.id}
        floatingEvents={floatingEvents}
        actionEvents={actionEvents}
        buildItemUid={buildItemUid}
        onMove={(x, y) => socketRef.current?.emit('player:move', { x, y })}
        onInteract={(targetType, targetId) => socketRef.current?.emit('player:interact', { targetType, targetId })}
        onBuildAt={(x, y) => {
          if (!buildItemUid) return;
          socketRef.current?.emit('player:build', { itemUid: buildItemUid, x, y });
          setBuildItemUid(null);
        }}
      />

      {/* === TOP HUD === */}
      <div className="pointer-events-none fixed top-0 inset-x-0 z-20 p-3 flex flex-wrap items-start justify-between gap-2">
        {/* Character & Survival Bars */}
        <div className="pointer-events-auto dst-panel rounded-xl px-3.5 py-2.5 min-w-[260px]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-amber-900/70 border border-amber-400 flex items-center justify-center font-bold text-xs text-amber-100">
                {character.level}
              </div>
              <div>
                <div className="text-sm font-bold text-amber-100 flex items-center gap-1.5">
                  {character.name}
                  {isVip && <Crown className="w-3.5 h-3.5 text-amber-400" />}
                </div>
                <div className="text-[10px] text-stone-400">
                  ATK {character.atk} • DEF {character.def} • Gather Lv.{character.skills.gather.level}
                </div>
              </div>
            </div>
            <button
              onClick={() => {
                setStoredToken(null);
                setToken(null);
                setCharacter(null);
              }}
              title="ออกจากระบบ"
              className="p-1.5 rounded hover:bg-stone-800 text-stone-400 hover:text-red-300"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 mt-2.5 text-[10px]">
            <div>
              <div className="flex justify-between text-red-300">
                <span>HP</span>
                <span>
                  {character.hp}/{character.maxHp}
                </span>
              </div>
              <div className="h-1.5 bg-stone-900 rounded overflow-hidden">
                <div className="h-full bg-red-500 transition-all" style={{ width: `${(character.hp / character.maxHp) * 100}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-amber-300">
                <span>Hunger</span>
                <span>
                  {character.hunger}/{character.maxHunger}
                </span>
              </div>
              <div className="h-1.5 bg-stone-900 rounded overflow-hidden">
                <div className="h-full bg-amber-500 transition-all" style={{ width: `${(character.hunger / character.maxHunger) * 100}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-sky-300">
                <span>EXP</span>
                <span>
                  {character.exp}/{character.nextLevelExp}
                </span>
              </div>
              <div className="h-1.5 bg-stone-900 rounded overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-all"
                  style={{ width: `${Math.min(100, (character.exp / character.nextLevelExp) * 100)}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-emerald-300">
                <span>Auto Fatigue</span>
                <span>
                  {character.fatigue}/{character.maxFatigue}
                </span>
              </div>
              <div className="h-1.5 bg-stone-900 rounded overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all"
                  style={{ width: `${(character.fatigue / character.maxFatigue) * 100}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Center: Day/Night Clock & Current Island */}
        <button
          onClick={() => openPanel('islands')}
          className="pointer-events-auto dst-panel rounded-xl px-4 py-2 flex items-center gap-3 hover:border-amber-400 transition"
        >
          {dayPhase === 'day' && <Sun className="w-5 h-5 text-amber-300" />}
          {dayPhase === 'dusk' && <Sunrise className="w-5 h-5 text-orange-400" />}
          {dayPhase === 'night' && <Moon className="w-5 h-5 text-indigo-300" />}
          <div className="text-left">
            <div className="text-xs font-bold text-amber-100">{snapshot?.island.nameTh || 'กำลังโหลดเกาะ...'}</div>
            <div className="text-[10px] text-stone-400">
              วันที่ {snapshot?.dayCount || 1} •{' '}
              {dayPhase === 'day' ? 'กลางวัน (ปลอดภัย)' : dayPhase === 'dusk' ? 'โพล้เพล้' : 'กลางคืน (อสูรเงาออกล่า!)'}
            </div>
          </div>
        </button>

        {/* Right: Currencies + Active Quest Tracker */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="dst-panel rounded-xl px-3.5 py-2 flex items-center gap-4 text-xs font-bold">
            <div className="text-amber-200">🐚 {character.shells.toLocaleString()} Shells</div>
            <button onClick={() => openPanel('shop')} className="text-amber-400 hover:text-amber-300">
              💎 {character.amber.toLocaleString()} Amber +
            </button>
          </div>

          {(() => {
            const currentQuest = quests.find((q) => !q.claimed);
            if (!currentQuest) return null;
            return (
              <div className="dst-panel rounded-xl px-3.5 py-2.5 w-64 text-left border-amber-500/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-amber-400">
                    📜 เป้าหมายหลัก ({quests.filter((q) => q.claimed).length}/{quests.length})
                  </span>
                  {currentQuest.completed && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-[10px] font-bold text-white animate-pulse">
                      สำเร็จ!
                    </span>
                  )}
                </div>
                <div className="text-xs font-bold text-amber-100 mt-1">{currentQuest.titleTh}</div>
                <div className="text-[11px] text-stone-300 mt-0.5">{currentQuest.descriptionTh}</div>
                <div className="text-[10px] text-stone-400 mt-1">💡 {currentQuest.hintTh}</div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] text-amber-300 font-semibold">รางวัล: {currentQuest.rewardText}</span>
                  {currentQuest.completed && (
                    <button
                      onClick={async () => {
                        try {
                          const res = await apiRequest('/quests/claim', {
                            method: 'POST',
                            body: JSON.stringify({ questId: currentQuest.id }),
                          });
                          setCharacter(res.character);
                          setInventory(res.inventory);
                          setQuests(res.quests);
                          showToast(`รับรางวัล "${res.questTitle}" สำเร็จ!`);
                        } catch (e: any) {
                          showToast(e.message);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-bold text-white shrink-0"
                    >
                      รับรางวัล
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* === LIVE CHAT (Bottom-Left) === */}
      <div className="fixed bottom-20 left-3 z-20 w-72 hidden md:flex flex-col dst-panel rounded-xl overflow-hidden opacity-90 hover:opacity-100 transition">
        <div className="h-32 overflow-y-auto p-2.5 space-y-1 text-[11px]">
          {chatMessages.map((m) => (
            <div key={m.id} className="leading-snug break-words">
              <span
                className={
                  m.channel === 'system'
                    ? 'text-amber-400 font-bold'
                    : m.channel === 'trade'
                    ? 'text-emerald-400 font-bold'
                    : 'text-sky-300 font-bold'
                }
              >
                [{m.channel === 'trade' ? 'Trade' : m.channel === 'system' ? 'SYS' : 'Global'}] {m.senderName}:
              </span>{' '}
              <span className="text-stone-200">{m.text}</span>
            </div>
          ))}
        </div>
        <form onSubmit={handleSendChat} className="flex border-t border-stone-700/80 bg-black/50">
          <button
            type="button"
            onClick={() => setChatChannel((c) => (c === 'global' ? 'trade' : 'global'))}
            className="px-2 text-[10px] font-bold text-amber-300 border-r border-stone-700"
          >
            {chatChannel === 'global' ? 'Global' : 'Trade'}
          </button>
          <input
            type="text"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder="พิมพ์แชท..."
            className="flex-1 bg-transparent px-2 py-1.5 text-xs outline-none"
          />
          <button type="submit" className="px-2.5 text-amber-400 hover:text-amber-200">
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>

      {/* === BOTTOM ACTION BAR === */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 dst-panel px-3 py-2 rounded-2xl">
        <button
          onClick={() => {
            if (character.islandId === 'home') {
              showToast('กรุณาเดินทางไปเกาะป่า (Wild Island) เพื่อเปิด Auto-Farm');
              return;
            }
            socketRef.current?.emit('player:autofarm', {
              ...character.autoFarm,
              enabled: !character.autoFarm.enabled,
            });
          }}
          className={`px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 border transition ${
            character.autoFarm.enabled
              ? 'bg-amber-600 border-amber-300 text-white shadow-[0_0_16px_rgba(245,158,11,0.6)] animate-pulse'
              : 'dst-button text-amber-100'
          }`}
        >
          <Bot className="w-4 h-4" />
          {character.autoFarm.enabled ? 'AUTO: ON' : 'AUTO'}
        </button>

        <button onClick={() => openPanel('autofarm')} className="px-2.5 py-2 rounded-xl dst-button text-[11px] text-stone-300">
          ตั้งค่า Auto
        </button>
        <button onClick={() => openPanel('bag')} className="px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5">
          <ShoppingBag className="w-4 h-4 text-amber-300" /> กระเป๋า
        </button>
        <button onClick={() => openPanel('craft')} className="px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5">
          <Hammer className="w-4 h-4 text-amber-300" /> คราฟต์
        </button>
        <button onClick={() => openPanel('market')} className="px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5 relative">
          <Store className="w-4 h-4 text-emerald-300" /> ตลาด/เทรด
          {tradeOffers.length > 0 && (
            <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-600 text-[10px] flex items-center justify-center font-bold">
              {tradeOffers.length}
            </span>
          )}
        </button>
        <button onClick={() => openPanel('shop')} className="px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5">
          <Crown className="w-4 h-4 text-amber-400" /> เติมเงิน
        </button>
        <button onClick={() => openPanel('islands')} className="px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5">
          <Map className="w-4 h-4 text-sky-300" /> เกาะ
        </button>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-stone-900/95 border border-amber-500/70 text-amber-100 text-xs font-semibold shadow-xl">
          {toast}
        </div>
      )}

      {/* Modals */}
      <GamePanels
        activePanel={activePanel}
        onClose={() => setActivePanel(null)}
        character={character}
        inventory={inventory}
        itemsMap={itemsMap}
        traitsMap={traitsMap}
        recipes={recipes}
        islands={islands}
        marketListings={marketListings}
        tradeOffers={tradeOffers}
        shopState={shopState}
        onEquip={async (uid) => {
          try {
            const res = await apiRequest('/inventory/equip', { method: 'POST', body: JSON.stringify({ uid }) });
            setCharacter(res.character);
            setInventory(res.inventory);
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onUse={async (uid) => {
          try {
            const res = await apiRequest('/inventory/use', { method: 'POST', body: JSON.stringify({ uid }) });
            setCharacter(res.character);
            setInventory(res.inventory);
            showToast('ใช้งานไอเทมเรียบร้อย!');
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onRepair={async (uid) => {
          try {
            const res = await apiRequest('/inventory/repair', { method: 'POST', body: JSON.stringify({ uid }) });
            setCharacter(res.character);
            setInventory(res.inventory);
            showToast(`ซ่อมแซมสำเร็จ (-${res.cost} Shells)`);
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onStartBuild={(uid) => {
          if (character.islandId !== 'home') {
            showToast('กรุณาเดินทางกลับเกาะบ้าน (Home Island) ก่อนวางสิ่งปลูกสร้าง');
            return;
          }
          setBuildItemUid(uid);
        }}
        onCraft={async (recipeId) => {
          try {
            const res = await apiRequest('/craft', { method: 'POST', body: JSON.stringify({ recipeId }) });
            setCharacter(res.character);
            setInventory(res.inventory);
            const tMsg = res.traits?.length ? ` (สืบทอด ${res.traits.length} Trait ★)` : '';
            showToast(`คราฟต์ ${res.craftedItem} สำเร็จ!${tMsg}`);
            apiRequest<{ quests: QuestProgress[] }>('/quests').then((r) => setQuests(r.quests)).catch(() => {});
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onUpdateAutoFarm={(cfg: AutoFarmConfig) => {
          socketRef.current?.emit('player:autofarm', cfg);
        }}
        onListMarket={async (uid, priceShells) => {
          try {
            const res = await apiRequest('/market/list', {
              method: 'POST',
              body: JSON.stringify({ uid, priceShells }),
            });
            setCharacter(res.character);
            setInventory(res.inventory);
            setMarketListings(res.listings);
            showToast('วางขายในตลาดกลางเรียบร้อย!');
            apiRequest<{ quests: QuestProgress[] }>('/quests').then((r) => setQuests(r.quests)).catch(() => {});
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onBuyMarket={async (listingId) => {
          try {
            const res = await apiRequest('/market/buy', { method: 'POST', body: JSON.stringify({ listingId }) });
            setCharacter(res.character);
            setInventory(res.inventory);
            setMarketListings(res.listings);
            showToast('ซื้อไอเทมจากตลาดกลางสำเร็จ!');
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onCancelMarket={async (listingId) => {
          try {
            const res = await apiRequest('/market/cancel', { method: 'POST', body: JSON.stringify({ listingId }) });
            setCharacter(res.character);
            setInventory(res.inventory);
            setMarketListings(res.listings);
            showToast('ยกเลิกการขายและรับของคืนแล้ว');
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onRefreshMarket={async (search, category) => {
          const qs = new URLSearchParams({ search, category }).toString();
          const res = await apiRequest<{ listings: MarketListing[] }>(`/market?${qs}`);
          setMarketListings(res.listings);
        }}
        onSendTrade={async (targetName, itemUid, requestShells) => {
          try {
            const res = await apiRequest('/trade/send', {
              method: 'POST',
              body: JSON.stringify({ targetName, itemUid, requestShells }),
            });
            setCharacter(res.character);
            setInventory(res.inventory);
            setTradeOffers(res.offers);
            showToast(`ส่งคำขอเทรดให้ ${targetName} แล้ว!`);
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onRespondTrade={async (offerId, accept) => {
          try {
            const res = await apiRequest('/trade/respond', {
              method: 'POST',
              body: JSON.stringify({ offerId, accept }),
            });
            setCharacter(res.character);
            setInventory(res.inventory);
            setTradeOffers(res.offers);
            showToast(accept ? 'เทรดสำเร็จเรียบร้อย!' : 'ยกเลิก/ปฏิเสธคำขอเทรดแล้ว');
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onPurchasePack={async (packageId) => {
          try {
            const res = await apiRequest('/shop/purchase', { method: 'POST', body: JSON.stringify({ packageId }) });
            setCharacter(res.character);
            setInventory(res.inventory);
            setShopState(res.shop);
            showToast(`ซื้อ ${res.packageName} สำเร็จ!`);
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onEquipSkin={async (skinId) => {
          try {
            const res = await apiRequest('/shop/equip-skin', { method: 'POST', body: JSON.stringify({ skinId }) });
            setCharacter(res.character);
            showToast(`เปลี่ยนสกินเป็น ${skinId} แล้ว!`);
          } catch (e: any) {
            showToast(e.message);
          }
        }}
        onTravel={(islandId) => {
          setBuildItemUid(null);
          socketRef.current?.emit('player:travel', { islandId });
        }}
      />
    </div>
  );
}

export default App;
