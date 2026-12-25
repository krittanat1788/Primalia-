import React, { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Bot,
  Crown,
  Hammer,
  Map,
  Moon,
  Send,
  ShoppingBag,
  Store,
  Sun,
  Sunrise,
  Sword,
  Swords,
} from 'lucide-react';
import { apiRequest, getStoredToken, setStoredToken } from './api';
import { WorldCanvas } from './game/WorldCanvas';
import { AbilityBar, toTimers, useAbilitySlots, type AbilityTimers } from './ui/AbilityBar';
import { AuthScreen } from './ui/AuthScreen';
import { GamePanels, type PanelId } from './ui/GamePanels';
import { hasAutoWork } from './ui/AutoFarmPanel';
import { Hotbar, useHotbar } from './ui/Hotbar';
import { DraggablePanel } from './ui/DraggablePanel';
import { Minimap } from './ui/Minimap';
import { StatPanel } from './ui/StatPanel';
import { SurvivalAlert } from './ui/SurvivalAlert';
import type { CreatorConfigs } from './ui/CharacterCreator';
import type {
  AbilityCooldowns,
  AbilityDef,
  AutoFarmConfig,
  AutoFarmTarget,
  CharacterState,
  ChatMessage,
  ExploredMap,
  FloatingTextEvent,
  InventoryItem,
  IslandDef,
  ItemDef,
  MarketListing,
  P2PTradeOffer,
  QuestProgress,
  RecipeDef,
  ShopPackage,
  StarterChoices,
  StatDef,
  TraitDef,
  WorldActionEvent,
  WorldSnapshot,
  WorldUpdate,
} from '../../shared/src/types';

export function App() {
  const [token, setToken] = useState<string | null>(getStoredToken());
  const [character, setCharacter] = useState<CharacterState | null>(null);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [snapshot, setSnapshot] = useState<WorldSnapshot | null>(null);
  const [explored, setExplored] = useState<ExploredMap | null>(null);
  // Hits and texts for the world to show; a queue, as one blow can land on many at once
  const floatingQueue = useRef<FloatingTextEvent[]>([]);
  const actionQueue = useRef<WorldActionEvent[]>([]);

  // Static data-driven configs from server
  const [items, setItems] = useState<ItemDef[]>([]);
  const [traits, setTraits] = useState<TraitDef[]>([]);
  const [recipes, setRecipes] = useState<RecipeDef[]>([]);
  const [islands, setIslands] = useState<IslandDef[]>([]);
  const [autoFarmTargets, setAutoFarmTargets] = useState<AutoFarmTarget[]>([]);
  const [stats, setStats] = useState<StatDef[]>([]);
  const [abilities, setAbilities] = useState<AbilityDef[]>([]);
  const [starters, setStarters] = useState<StarterChoices | null>(null);

  // Dynamic panels
  const [openPanels, setOpenPanels] = useState<PanelId[]>([]); // open windows, front-most last
  const [marketListings, setMarketListings] = useState<MarketListing[]>([]);
  const [tradeOffers, setTradeOffers] = useState<P2PTradeOffer[]>([]);
  const [quests, setQuests] = useState<QuestProgress[]>([]);
  const [shopState, setShopState] = useState<{
    packages: ShopPackage[];
    testPurchases: boolean;
    purchasedOneTime: string[];
    unlockedSkins: string[];
  } | null>(null);

  const [abilityTimers, setAbilityTimers] = useState<AbilityTimers>({});
  const [buildItemUid, setBuildItemUid] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatChannel, setChatChannel] = useState<'global' | 'trade'>('global');
  const [toast, setToast] = useState<string | null>(null);

  // One click = one hit, or one click = keep hitting until the target is gone
  const [repeatAttack, setRepeatAttack] = useState(() => localStorage.getItem('wildveil_repeat_attack') === '1');
  const toggleRepeatAttack = () => {
    const next = !repeatAttack;
    localStorage.setItem('wildveil_repeat_attack', next ? '1' : '0');
    setRepeatAttack(next);
    showToast(next ? 'ตีต่อเนื่อง: คลิกครั้งเดียว ตีจนเป้าหมายหมด (เดินเพื่อหยุด)' : 'ตีทีละครั้ง: คลิกหนึ่งครั้ง ตีหนึ่งที');
  };

  const [sessionReplaced, setSessionReplaced] = useState(false);

  const socketRef = useRef<Socket | null>(null);

  const itemsMap = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);
  const traitsMap = useMemo(() => Object.fromEntries(traits.map((t) => [t.id, t])), [traits]);

  const hotbar = useHotbar(character?.id, inventory, itemsMap);
  const abilitySlots = useAbilitySlots(character, abilities);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  };

  // Load configs once, trying again while the server is not up yet
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout>;
    const load = () =>
      apiRequest<{
        items: ItemDef[];
        traits: TraitDef[];
        recipes: RecipeDef[];
        islands: IslandDef[];
        autoFarmTargets: AutoFarmTarget[];
        stats: StatDef[];
        abilities: AbilityDef[];
        starters: StarterChoices;
      }>('/configs')
        .then((cfg) => {
          setItems(cfg.items);
          setTraits(cfg.traits);
          setRecipes(cfg.recipes);
          setIslands(cfg.islands);
          setAutoFarmTargets(cfg.autoFarmTargets);
          setStats(cfg.stats);
          setAbilities(cfg.abilities);
          setStarters(cfg.starters);
        })
        .catch(() => {
          retry = setTimeout(load, 2000);
        });
    load();
    return () => clearTimeout(retry);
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
    socket.on('world:update', ({ islandId, ...update }: WorldUpdate) => {
      // Anything still in flight from the island just left is dropped
      setSnapshot((prev) => (prev?.island.id === islandId ? { ...prev, ...update } : prev));
    });
    socket.on('world:explored', (map: ExploredMap) => setExplored(map));
    socket.on('player:update', (data: { character: CharacterState; inventory: InventoryItem[] }) => {
      setCharacter(data.character);
      setInventory(data.inventory);
      apiRequest<{ quests: QuestProgress[] }>('/quests')
        .then((r) => setQuests(r.quests))
        .catch(() => {});
    });
    socket.on('world:floatingText', (ev: FloatingTextEvent) => {
      floatingQueue.current = [...floatingQueue.current.slice(-59), ev];
    });
    socket.on('world:action', (ev: WorldActionEvent) => {
      actionQueue.current = [...actionQueue.current.slice(-59), ev];
    });
    socket.on('ability:cooldowns', (cooldowns: AbilityCooldowns) => setAbilityTimers(toTimers(cooldowns)));
    socket.on('world:error', (msg: string) => showToast(msg));
    socket.on('session:replaced', () => setSessionReplaced(true));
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

  const closePanel = (panel: PanelId) => setOpenPanels((open) => open.filter((p) => p !== panel));
  const focusPanel = (panel: PanelId) =>
    setOpenPanels((open) => (open[open.length - 1] === panel ? open : [...open.filter((p) => p !== panel), panel]));

  // Esc closes the front-most window
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPanels((open) => (open.length ? open.slice(0, -1) : open));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openPanel = async (panel: PanelId) => {
    focusPanel(panel);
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

  /** Menu buttons: open the window, bring it forward if covered, close it if already in front. */
  const togglePanel = (panel: PanelId) => {
    if (openPanels[openPanels.length - 1] === panel) closePanel(panel);
    else if (openPanels.includes(panel)) focusPanel(panel);
    else openPanel(panel);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    socketRef.current?.emit('chat:send', { channel: chatChannel, text: chatInput });
    setChatInput('');
  };

  if (!token || !character) {
    const creator: CreatorConfigs | null = starters && { starters, items, stats, abilities };
    return (
      <AuthScreen
        configs={creator}
        onSuccess={(data) => {
          setCharacter(data.character);
          setInventory(data.inventory);
          setToken(data.token);
        }}
      />
    );
  }

  if (sessionReplaced) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-4 bg-stone-950 text-center text-amber-100 p-6">
        <p className="font-bold">ตัวละครนี้ถูกเปิดเล่นในแท็บหรืออุปกรณ์อื่นแล้ว</p>
        <button
          onClick={() => window.location.reload()}
          className="px-5 py-2 rounded-lg bg-amber-700 hover:bg-amber-600 text-sm font-bold text-white"
        >
          กลับมาเล่นที่นี่
        </button>
      </div>
    );
  }

  const isVip = Boolean(character.vipExpireAt && character.vipExpireAt > Date.now());
  const dayPhase = snapshot?.dayPhase || 'day';

  const equipItem = async (uid: string) => {
    try {
      const res = await apiRequest('/inventory/equip', { method: 'POST', body: JSON.stringify({ uid }) });
      setCharacter(res.character);
      setInventory(res.inventory);
    } catch (e: any) {
      showToast(e.message);
    }
  };
  const consumeItem = async (uid: string) => {
    try {
      const res = await apiRequest('/inventory/use', { method: 'POST', body: JSON.stringify({ uid }) });
      setCharacter(res.character);
      setInventory(res.inventory);
      showToast('ใช้งานไอเทมเรียบร้อย!');
    } catch (e: any) {
      showToast(e.message);
    }
  };
  const startBuild = (uid: string) => {
    if (character.islandId !== 'home') {
      showToast('กรุณาเดินทางกลับเกาะบ้าน (Home Island) ก่อนวางสิ่งปลูกสร้าง');
      return;
    }
    setBuildItemUid(uid);
  };

  const activateHotbarItem = (item: InventoryItem, def: ItemDef) => {
    if (def.category === 'structure') {
      if (buildItemUid === item.uid) setBuildItemUid(null);
      else startBuild(item.uid);
    } else if (def.category === 'food' || def.category === 'consumable') {
      consumeItem(item.uid);
    } else {
      equipItem(item.uid);
    }
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#120f0c]">
      {/* 2.5D PixiJS World */}
      <WorldCanvas
        snapshot={snapshot}
        selfCharId={character.id}
        floatingQueue={floatingQueue}
        actionQueue={actionQueue}
        buildItemUid={buildItemUid}
        onMove={(x, y, direct) => socketRef.current?.emit('player:move', { x, y, direct })}
        onInteract={(targetType, targetId) =>
          socketRef.current?.emit('player:interact', { targetType, targetId, repeat: repeatAttack })
        }
        onBuildAt={(x, y) => {
          if (!buildItemUid) return;
          socketRef.current?.emit('player:build', { itemUid: buildItemUid, x, y });
          setBuildItemUid(null);
        }}
      />

      {snapshot && <SurvivalAlert snapshot={snapshot} character={character} />}

      {/* === TOP HUD === */}
      <div className="pointer-events-none fixed top-0 inset-x-0 z-20 p-3 flex flex-wrap items-start justify-between gap-2">
        {/* Character & Survival Bars */}
        <StatPanel
          character={character}
          isVip={isVip}
          onOpenStats={() => togglePanel('stats')}
          onOpenAbilities={() => togglePanel('abilities')}
          onLogout={() => {
            setStoredToken(null);
            setToken(null);
            setCharacter(null);
          }}
        />

        {/* Center: Day/Night Clock & Current Island */}
        <button
          onClick={() => togglePanel('islands')}
          className="pointer-events-auto dst-panel rounded-xl px-4 py-2 flex items-center gap-3 hover:border-amber-400 transition"
        >
          {dayPhase === 'day' && <Sun className="w-5 h-5 text-amber-300" />}
          {dayPhase === 'dusk' && <Sunrise className="w-5 h-5 text-orange-400" />}
          {dayPhase === 'night' && <Moon className="w-5 h-5 text-indigo-300" />}
          <div className="text-left">
            <div className="text-xs font-bold text-amber-100">{snapshot?.island.nameTh || 'กำลังโหลดเกาะ...'}</div>
            <div className="text-[10px] text-stone-400">
              วันที่ {snapshot?.dayCount || 1} •{' '}
              {dayPhase === 'day' ? 'กลางวัน (ปลอดภัย)' : dayPhase === 'dusk' ? 'โพล้เพล้ (เตรียมคบเพลิง!)' : 'กลางคืน (อยู่ใกล้แสงไฟ!)'}
            </div>
          </div>
        </button>

        {/* Right: Currencies + Active Quest Tracker */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="dst-panel rounded-xl px-3.5 py-2 flex items-center gap-4 text-xs font-bold">
            <div className="text-amber-200">🐚 {character.shells.toLocaleString()} Shells</div>
            <button onClick={() => togglePanel('shop')} className="text-amber-400 hover:text-amber-300">
              💎 {character.amber.toLocaleString()} Amber +
            </button>
          </div>

          {snapshot && (
            <Minimap
              snapshot={snapshot}
              explored={explored}
              selfCharId={character.id}
              onMove={(x, y) => socketRef.current?.emit('player:move', { x, y })}
            />
          )}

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

      {/* === LIVE CHAT (starts bottom-left, draggable) === */}
      <DraggablePanel
        id="chat"
        title="แชท"
        className="fixed z-20 w-72 hidden md:flex flex-col dst-panel rounded-xl overflow-hidden opacity-90 hover:opacity-100 transition-opacity"
        restingClassName="bottom-20 max-xl:bottom-36 left-3"
      >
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
      </DraggablePanel>

      {/* === HOTBAR + BOTTOM ACTION BAR === */}
      <div className="pointer-events-none fixed bottom-3 inset-x-0 z-20 flex flex-col items-center gap-2">
      <div className="pointer-events-auto flex flex-wrap justify-center gap-2">
        <AbilityBar
          slots={abilitySlots.slots}
          abilities={abilities}
          character={character}
          timers={abilityTimers}
          onUse={(id) => socketRef.current?.emit('player:ability', { id })}
          onEmpty={() => openPanel('abilities')}
        />
        <Hotbar
          slots={hotbar.slots}
          inventory={inventory}
          itemsMap={itemsMap}
          buildItemUid={buildItemUid}
          onActivate={activateHotbarItem}
          onClear={(index) => hotbar.assign(index, null)}
          onEmpty={() => showToast('ช่องนี้ว่างอยู่ ตั้งไอเทมได้จากหน้าต่างกระเป๋า')}
        />
      </div>
      <div className="pointer-events-auto flex items-center gap-2 dst-panel px-3 py-2 rounded-2xl">
        <button
          onClick={() => {
            if (character.islandId === 'home') {
              showToast('กรุณาเดินทางไปเกาะป่า (Wild Island) เพื่อเปิด Auto-Farm');
              return;
            }
            if (!character.autoFarm.enabled && !hasAutoWork(character.autoFarm, autoFarmTargets, character.islandId)) {
              showToast('สิ่งที่ตั้งไว้ให้ Auto ทำไม่มีบนเกาะนี้ เลือกใหม่ได้ที่ ตั้งค่า Auto');
              openPanel('autofarm');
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

        <button
          onClick={toggleRepeatAttack}
          aria-pressed={repeatAttack}
          title="สลับการตี: ทีละครั้ง / ต่อเนื่อง"
          className={`px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
            repeatAttack ? 'text-amber-300' : ''
          }`}
        >
          {repeatAttack ? <Swords className="w-4 h-4" /> : <Sword className="w-4 h-4 text-stone-300" />}
          {repeatAttack ? 'ตีต่อเนื่อง' : 'ตีทีละครั้ง'}
        </button>

        <button onClick={() => togglePanel('autofarm')} className="px-2.5 py-2 rounded-xl dst-button text-[11px] text-stone-300">
          ตั้งค่า Auto
        </button>
        <button onClick={() => togglePanel('bag')} className="px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5">
          <ShoppingBag className="w-4 h-4 text-amber-300" /> กระเป๋า
        </button>
        <button onClick={() => togglePanel('craft')} className="px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5">
          <Hammer className="w-4 h-4 text-amber-300" /> คราฟต์
        </button>
        <button onClick={() => togglePanel('market')} className="px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5 relative">
          <Store className="w-4 h-4 text-emerald-300" /> ตลาด/เทรด
          {tradeOffers.length > 0 && (
            <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-600 text-[10px] flex items-center justify-center font-bold">
              {tradeOffers.length}
            </span>
          )}
        </button>
        <button onClick={() => togglePanel('shop')} className="px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5">
          <Crown className="w-4 h-4 text-amber-400" /> เติมเงิน
        </button>
        <button onClick={() => togglePanel('islands')} className="px-3 py-2 rounded-xl dst-button text-xs font-semibold flex items-center gap-1.5">
          <Map className="w-4 h-4 text-sky-300" /> เกาะ
        </button>
      </div>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-stone-900/95 border border-amber-500/70 text-amber-100 text-xs font-semibold shadow-xl">
          {toast}
        </div>
      )}

      {/* Floating windows; sorted so that raising one never remounts another */}
      {[...openPanels].sort().map((panel) => (
        <GamePanels
          key={panel}
          panel={panel}
          zIndex={30 + openPanels.indexOf(panel)}
          onFocus={() => focusPanel(panel)}
          onClose={() => closePanel(panel)}
          character={character}
          inventory={inventory}
          itemsMap={itemsMap}
          traitsMap={traitsMap}
          recipes={recipes}
          islands={islands}
          autoFarmTargets={autoFarmTargets}
          stats={stats}
          abilities={abilities}
          abilitySlots={abilitySlots.slots}
          onAssignAbility={abilitySlots.assign}
          marketListings={marketListings}
          tradeOffers={tradeOffers}
          shopState={shopState}
          hotbarSlots={hotbar.slots}
          onAssignHotbar={hotbar.assign}
          onAllocateStats={async (adds) => {
            try {
              const res = await apiRequest('/stats/allocate', { method: 'POST', body: JSON.stringify({ adds }) });
              setCharacter(res.character);
              showToast('อัปสเตตัสแล้ว!');
              return true;
            } catch (e: any) {
              showToast(e.message);
              return false;
            }
          }}
          onResetStats={async () => {
            try {
              const res = await apiRequest('/stats/reset', { method: 'POST' });
              setCharacter(res.character);
              showToast(`ล้างแต้มแล้ว (-${res.cost} Shells)`);
            } catch (e: any) {
              showToast(e.message);
            }
          }}
          onLearnAbilities={async (adds) => {
            try {
              const res = await apiRequest('/abilities/learn', { method: 'POST', body: JSON.stringify({ adds }) });
              setCharacter(res.character);
              showToast('อัปสกิลแล้ว!');
              return true;
            } catch (e: any) {
              showToast(e.message);
              return false;
            }
          }}
          onResetAbilities={async () => {
            try {
              const res = await apiRequest('/abilities/reset', { method: 'POST' });
              setCharacter(res.character);
              showToast(`ล้างสกิลแล้ว (-${res.cost} Shells)`);
            } catch (e: any) {
              showToast(e.message);
            }
          }}
          onEquip={equipItem}
          onUse={consumeItem}
          onStartBuild={startBuild}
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
            // Show it at once, so a quick second change builds on this one
            setCharacter((c) => c && { ...c, autoFarm: cfg });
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
      ))}
    </div>
  );
}

export default App;
