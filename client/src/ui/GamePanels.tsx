import React, { useState } from 'react';
import { X, Hammer, ShoppingBag, Store, Bot, Map, Wrench, Sparkles, Crown, ArrowLeftRight } from 'lucide-react';
import type {
  AutoFarmConfig,
  CharacterState,
  InventoryItem,
  IslandDef,
  ItemDef,
  MarketListing,
  P2PTradeOffer,
  RecipeDef,
  ShopPackage,
  TraitDef,
} from '../../../shared/src/types';

export type ActivePanel = 'bag' | 'craft' | 'autofarm' | 'market' | 'shop' | 'islands' | null;

interface PanelsProps {
  activePanel: ActivePanel;
  onClose: () => void;
  character: CharacterState;
  inventory: InventoryItem[];
  itemsMap: Record<string, ItemDef>;
  traitsMap: Record<string, TraitDef>;
  recipes: RecipeDef[];
  islands: IslandDef[];
  marketListings: MarketListing[];
  tradeOffers: P2PTradeOffer[];
  shopState: { packages: ShopPackage[]; purchasedOneTime: string[]; unlockedSkins: string[] } | null;
  onEquip: (uid: string) => void;
  onUse: (uid: string) => void;
  onRepair: (uid: string) => void;
  onStartBuild: (uid: string) => void;
  onCraft: (recipeId: string) => void;
  onUpdateAutoFarm: (cfg: AutoFarmConfig) => void;
  onListMarket: (uid: string, price: number) => void;
  onBuyMarket: (listingId: string) => void;
  onCancelMarket: (listingId: string) => void;
  onRefreshMarket: (search: string, category: string) => void;
  onSendTrade: (targetName: string, itemUid: string, requestShells: number) => void;
  onRespondTrade: (offerId: string, accept: boolean) => void;
  onPurchasePack: (packageId: string) => void;
  onEquipSkin: (skinId: string) => void;
  onTravel: (islandId: string) => void;
}

const rarityBorder: Record<string, string> = {
  common: 'border-stone-600',
  uncommon: 'border-emerald-500/80',
  rare: 'border-sky-400/90',
  epic: 'border-purple-400/90',
};

export const GamePanels: React.FC<PanelsProps> = (props) => {
  const { activePanel, onClose, character, inventory, itemsMap, traitsMap } = props;
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [sellPrice, setSellPrice] = useState('50');
  const [tradeTarget, setTradeTarget] = useState('');
  const [tradeShells, setTradeShells] = useState('0');
  const [marketTab, setMarketTab] = useState<'auction' | 'p2p'>('auction');
  const [marketSearch, setMarketSearch] = useState('');
  const [marketCat, setMarketCat] = useState('all');

  if (!activePanel) return null;

  const selectedItem = inventory.find((i) => i.uid === selectedUid) || null;
  const selectedDef = selectedItem ? itemsMap[selectedItem.itemId] : null;
  const isVip = Boolean(character.vipExpireAt && character.vipExpireAt > Date.now());

  const renderTraitBadges = (item: InventoryItem) => {
    if (!item.traits.length) return null;
    return (
      <div className="flex flex-wrap gap-1 mt-1">
        {item.traits.map((t, idx) => {
          const td = traitsMap[t.traitId];
          return (
            <span
              key={idx}
              className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-black/60 border border-stone-700"
              style={{ color: td?.color || '#fbbf24' }}
            >
              ★ {td?.nameTh || t.traitId} Lv.{t.tier}
            </span>
          );
        })}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-3">
      <div className="dst-panel w-full max-w-3xl max-h-[85vh] rounded-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-700/80 bg-black/30">
          <div className="flex items-center gap-2.5">
            {activePanel === 'bag' && <ShoppingBag className="w-5 h-5 text-amber-400" />}
            {activePanel === 'craft' && <Hammer className="w-5 h-5 text-amber-400" />}
            {activePanel === 'autofarm' && <Bot className="w-5 h-5 text-amber-400" />}
            {activePanel === 'market' && <Store className="w-5 h-5 text-amber-400" />}
            {activePanel === 'shop' && <Crown className="w-5 h-5 text-amber-400" />}
            {activePanel === 'islands' && <Map className="w-5 h-5 text-amber-400" />}
            <h2 className="font-display text-lg font-bold text-amber-100">
              {activePanel === 'bag' && `กระเป๋า & อุปกรณ์ (${inventory.length}/${character.bagSlots})`}
              {activePanel === 'craft' && `โต๊ะคราฟต์สืบทอด Trait (Craft Lv.${character.skills.craft.level})`}
              {activePanel === 'autofarm' && 'ตั้งค่าระบบ Auto-Farm (Server-Side)'}
              {activePanel === 'market' && 'ตลาดกลาง & เทรดผู้เล่น'}
              {activePanel === 'shop' && 'ร้านค้าเติมเงิน & แพคเกจ'}
              {activePanel === 'islands' && 'แผนที่เกาะ (Island Hopping)'}
            </h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-stone-800 text-stone-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {/* === INVENTORY PANEL === */}
          {activePanel === 'bag' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 grid grid-cols-3 sm:grid-cols-4 gap-2 content-start">
                {inventory.map((item) => {
                  const def = itemsMap[item.itemId];
                  if (!def) return null;
                  const active = selectedUid === item.uid;
                  return (
                    <button
                      key={item.uid}
                      onClick={() => setSelectedUid(item.uid)}
                      className={`p-2 rounded-xl bg-black/45 border-2 text-left transition relative ${
                        active ? 'ring-2 ring-amber-400 border-amber-400' : rarityBorder[def.rarity]
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <span className="text-2xl leading-none">{def.icon}</span>
                        <span className="text-xs font-bold text-stone-300">x{item.quantity}</span>
                      </div>
                      <div className="text-xs font-semibold mt-1.5 truncate text-parchment">{def.nameTh}</div>
                      {item.equippedSlot && (
                        <span className="inline-block mt-1 px-1.5 py-0.2 rounded bg-amber-600/80 text-[10px] text-white font-bold">
                          สวมใส่อยู่
                        </span>
                      )}
                      {item.traits.length > 0 && (
                        <span className="inline-block mt-1 ml-1 text-[10px] text-amber-300 font-bold">★Trait</span>
                      )}
                      {item.maxDurability && (
                        <div className="w-full h-1 bg-stone-800 rounded mt-1.5 overflow-hidden">
                          <div
                            className="h-full bg-emerald-400"
                            style={{ width: `${Math.round(((item.durability ?? 0) / item.maxDurability) * 100)}%` }}
                          />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Detail Column */}
              <div className="p-3.5 rounded-xl bg-black/40 border border-stone-700/80 flex flex-col justify-between">
                {selectedItem && selectedDef ? (
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="text-3xl">{selectedDef.icon}</span>
                      <div>
                        <div className="font-bold text-amber-100">{selectedDef.nameTh}</div>
                        <div className="text-[11px] text-stone-400 capitalize">
                          {selectedDef.category} • {selectedDef.rarity} {selectedItem.isBound ? '• ผูกมัด' : ''}
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-stone-300 mt-2.5">{selectedDef.description}</p>
                    {renderTraitBadges(selectedItem)}

                    {selectedItem.maxDurability && (
                      <div className="mt-2.5 text-xs text-stone-300">
                        ความทนทาน: <span className="font-bold text-emerald-300">{selectedItem.durability}/{selectedItem.maxDurability}</span>{' '}
                        <span className="text-stone-500">(ซ่อมแล้ว {selectedItem.repairCount}/{selectedItem.maxRepair})</span>
                      </div>
                    )}

                    <div className="mt-4 space-y-2">
                      {['weapon', 'tool', 'armor'].includes(selectedDef.category) && (
                        <button
                          onClick={() => props.onEquip(selectedItem.uid)}
                          className="w-full py-2 rounded-lg dst-button text-xs font-bold text-amber-100"
                        >
                          {selectedItem.equippedSlot ? 'ถอดอุปกรณ์' : 'สวมใส่อุปกรณ์'}
                        </button>
                      )}
                      {(selectedDef.category === 'food' || selectedDef.category === 'consumable') && (
                        <button
                          onClick={() => props.onUse(selectedItem.uid)}
                          className="w-full py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs font-bold text-white"
                        >
                          กดใช้ / กินทันที
                        </button>
                      )}
                      {selectedDef.category === 'structure' && (
                        <button
                          onClick={() => {
                            props.onStartBuild(selectedItem.uid);
                            onClose();
                          }}
                          className="w-full py-2 rounded-lg bg-amber-700 hover:bg-amber-600 text-xs font-bold text-white"
                        >
                          วางบนเกาะบ้าน (Build Mode)
                        </button>
                      )}
                      {selectedItem.maxDurability && (selectedItem.durability ?? 0) < selectedItem.maxDurability && (
                        <button
                          onClick={() => props.onRepair(selectedItem.uid)}
                          className="w-full py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-600 text-xs flex items-center justify-center gap-1"
                        >
                          <Wrench className="w-3.5 h-3.5" /> ซ่อมแซม ({25 + selectedItem.repairCount * 20} Shells)
                        </button>
                      )}

                      {/* Sell on Auction House */}
                      {!selectedItem.isBound && !selectedItem.equippedSlot && selectedDef.tradeable && (
                        <div className="pt-3 mt-3 border-t border-stone-800 space-y-2">
                          <div className="text-[11px] font-semibold text-amber-300">วางขายในตลาดกลาง</div>
                          <div className="flex gap-1.5">
                            <input
                              type="number"
                              min={5}
                              value={sellPrice}
                              onChange={(e) => setSellPrice(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded bg-black/60 border border-stone-700 text-xs"
                              placeholder="ราคา Shells"
                            />
                            <button
                              onClick={() => {
                                props.onListMarket(selectedItem.uid, Number(sellPrice));
                                setSelectedUid(null);
                              }}
                              className="px-3 py-1.5 rounded bg-amber-700 hover:bg-amber-600 text-xs font-bold whitespace-nowrap"
                            >
                              ตั้งขาย
                            </button>
                          </div>

                          <div className="text-[11px] font-semibold text-sky-300 pt-1">ส่งเทรดตัวต่อตัว (P2P)</div>
                          <input
                            type="text"
                            value={tradeTarget}
                            onChange={(e) => setTradeTarget(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded bg-black/60 border border-stone-700 text-xs"
                            placeholder="ชื่อตัวละครผู้รับ"
                          />
                          <div className="flex gap-1.5">
                            <input
                              type="number"
                              min={0}
                              value={tradeShells}
                              onChange={(e) => setTradeShells(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded bg-black/60 border border-stone-700 text-xs"
                              placeholder="ขอแลก Shells (0=ให้ฟรี)"
                            />
                            <button
                              onClick={() => {
                                props.onSendTrade(tradeTarget, selectedItem.uid, Number(tradeShells || 0));
                                setSelectedUid(null);
                              }}
                              className="px-3 py-1.5 rounded bg-sky-700 hover:bg-sky-600 text-xs font-bold whitespace-nowrap"
                            >
                              ส่งเทรด
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-center text-stone-500 text-xs my-auto py-10">
                    คลิกเลือกไอเทมในกระเป๋าเพื่อดูรายละเอียด สวมใส่ ซ่อม หรือวางขาย
                  </div>
                )}
              </div>
            </div>
          )}

          {/* === CRAFTING PANEL === */}
          {activePanel === 'craft' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {props.recipes.map((r) => {
                const resDef = itemsMap[r.resultItemId];
                if (!resDef) return null;
                const canSkill = character.skills.craft.level >= r.requiredSkillLevel;
                const hasAllIngs = r.ingredients.every((ing) => {
                  const total = inventory
                    .filter((i) => i.itemId === ing.itemId && !i.equippedSlot)
                    .reduce((s, i) => s + i.quantity, 0);
                  return total >= ing.quantity;
                });

                return (
                  <div key={r.id} className="p-3.5 rounded-xl bg-black/40 border border-stone-700/80 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="text-2xl">{resDef.icon}</span>
                          <div>
                            <div className="font-bold text-sm text-amber-100">
                              {resDef.nameTh} {r.resultQuantity > 1 ? `x${r.resultQuantity}` : ''}
                            </div>
                            <div className="text-[11px] text-stone-400">
                              Craft Lv.{r.requiredSkillLevel} • +{r.craftExp} Craft EXP
                            </div>
                          </div>
                        </div>
                        {r.inheritsTraits && (
                          <span className="px-2 py-0.5 rounded bg-amber-900/60 border border-amber-600/50 text-[10px] text-amber-300 font-semibold">
                            ★ สืบทอด Trait
                          </span>
                        )}
                      </div>
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {r.ingredients.map((ing) => {
                          const ingDef = itemsMap[ing.itemId];
                          const have = inventory
                            .filter((i) => i.itemId === ing.itemId && !i.equippedSlot)
                            .reduce((s, i) => s + i.quantity, 0);
                          const ok = have >= ing.quantity;
                          return (
                            <span
                              key={ing.itemId}
                              className={`px-2 py-0.5 rounded text-[11px] border ${
                                ok ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-200' : 'bg-red-950/40 border-red-800/60 text-red-300'
                              }`}
                            >
                              {ingDef?.icon} {ingDef?.nameTh} {have}/{ing.quantity}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    <button
                      disabled={!canSkill || !hasAllIngs}
                      onClick={() => props.onCraft(r.id)}
                      className="mt-3 w-full py-2 rounded-lg dst-button text-xs font-bold text-amber-100 disabled:opacity-40"
                    >
                      {!canSkill ? `ต้องการ Craft Lv.${r.requiredSkillLevel}` : 'คราฟต์ไอเทม'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* === AUTO-FARM PANEL === */}
          {activePanel === 'autofarm' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-700/50 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-amber-200 flex items-center gap-2">
                    <Sparkles className="w-4 h-4" /> สถานะ Auto-Farm: {character.autoFarm.enabled ? 'กำลังทำงาน' : 'ปิดอยู่'}
                  </div>
                  <div className="text-xs text-stone-300 mt-0.5">
                    Fatigue คงเหลือ: <span className="font-bold text-amber-300">{character.fatigue}/{character.maxFatigue}</span>{' '}
                    {isVip ? '(โบนัส Monthly Pass +60)' : '(อัปเกรด Monthly Pass เพื่อเพิ่มเป็น 160)'}
                  </div>
                </div>
                <button
                  onClick={() =>
                    props.onUpdateAutoFarm({
                      ...character.autoFarm,
                      enabled: !character.autoFarm.enabled,
                    })
                  }
                  className={`px-5 py-2.5 rounded-xl font-bold text-sm transition ${
                    character.autoFarm.enabled
                      ? 'bg-red-700 hover:bg-red-600 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  {character.autoFarm.enabled ? 'หยุด Auto-Farm' : 'เริ่ม Auto-Farm ทันที'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {[
                  { id: 'both', title: 'ฟาร์มผสม (แนะนำ)', desc: 'ตีมอนสเตอร์และเก็บทรัพยากรใกล้ตัว' },
                  { id: 'mobs', title: 'เน้นล่ามอนสเตอร์', desc: 'เก็บ EXP, Shells, เนื้อ และเขี้ยว' },
                  { id: 'resources', title: 'เน้นเก็บทรัพยากร', desc: 'ตัดไม้ ขุดแร่ เก็บเบอร์รี่และเส้นใย' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() =>
                      props.onUpdateAutoFarm({
                        ...character.autoFarm,
                        mode: opt.id as AutoFarmConfig['mode'],
                      })
                    }
                    className={`p-3 rounded-xl border text-left transition ${
                      character.autoFarm.mode === opt.id
                        ? 'bg-amber-900/50 border-amber-400 text-amber-100'
                        : 'bg-black/40 border-stone-700 text-stone-300 hover:border-stone-500'
                    }`}
                  >
                    <div className="font-bold text-sm">{opt.title}</div>
                    <div className="text-[11px] text-stone-400 mt-1">{opt.desc}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-black/40 border border-stone-700/70">
                <div>
                  <label className="text-xs text-stone-300 flex justify-between">
                    <span>กินอาหารอัตโนมัติเมื่อ Hunger ต่ำกว่า</span>
                    <span className="font-bold text-amber-300">{character.autoFarm.autoEatThreshold}%</span>
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={80}
                    value={character.autoFarm.autoEatThreshold}
                    onChange={(e) =>
                      props.onUpdateAutoFarm({ ...character.autoFarm, autoEatThreshold: Number(e.target.value) })
                    }
                    className="w-full mt-2 accent-amber-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-stone-300 flex justify-between">
                    <span>กดยาฟื้นพลังอัตโนมัติเมื่อ HP ต่ำกว่า</span>
                    <span className="font-bold text-emerald-300">{character.autoFarm.autoHealThreshold}%</span>
                  </label>
                  <input
                    type="range"
                    min={20}
                    max={85}
                    value={character.autoFarm.autoHealThreshold}
                    onChange={(e) =>
                      props.onUpdateAutoFarm({ ...character.autoFarm, autoHealThreshold: Number(e.target.value) })
                    }
                    className="w-full mt-2 accent-emerald-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* === MARKET & P2P TRADE PANEL === */}
          {activePanel === 'market' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex gap-2">
                  <button
                    onClick={() => setMarketTab('auction')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold ${
                      marketTab === 'auction' ? 'bg-amber-700 text-white' : 'bg-stone-800 text-stone-400'
                    }`}
                  >
                    ตลาดกลาง (Auction House)
                  </button>
                  <button
                    onClick={() => setMarketTab('p2p')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
                      marketTab === 'p2p' ? 'bg-sky-700 text-white' : 'bg-stone-800 text-stone-400'
                    }`}
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" /> เทรดตัวต่อตัว ({props.tradeOffers.length})
                  </button>
                </div>
                <div className="text-[11px] text-stone-400">
                  ภาษีตลาด: <span className="text-amber-300 font-bold">{isVip ? '5% (VIP)' : '7%'}</span> • วางขายได้จากหน้าต่างกระเป๋า
                </div>
              </div>

              {marketTab === 'auction' ? (
                <>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={marketSearch}
                      onChange={(e) => setMarketSearch(e.target.value)}
                      placeholder="ค้นหาชื่อไอเทม หรือ Trait..."
                      className="flex-1 px-3 py-1.5 rounded-lg bg-black/50 border border-stone-700 text-xs"
                    />
                    <select
                      value={marketCat}
                      onChange={(e) => setMarketCat(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-black/50 border border-stone-700 text-xs"
                    >
                      <option value="all">ทุกหมวด</option>
                      <option value="resource">วัตถุดิบ</option>
                      <option value="weapon">อาวุธ</option>
                      <option value="tool">เครื่องมือ</option>
                      <option value="armor">ชุดเกราะ</option>
                      <option value="food">อาหาร</option>
                    </select>
                    <button
                      onClick={() => props.onRefreshMarket(marketSearch, marketCat)}
                      className="px-3.5 py-1.5 rounded-lg dst-button text-xs font-bold"
                    >
                      ค้นหา
                    </button>
                  </div>

                  {props.marketListings.length === 0 ? (
                    <div className="text-center py-10 text-stone-500 text-sm">
                      ยังไม่มีรายการวางขายในตลาดกลาง — เปิดกระเป๋าเพื่อนำของมาตั้งขายได้เลย!
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {props.marketListings.map((l) => {
                        const def = itemsMap[l.item.itemId];
                        if (!def) return null;
                        const isMine = l.sellerId === character.id;
                        return (
                          <div
                            key={l.id}
                            className="p-3 rounded-xl bg-black/40 border border-stone-700/80 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3">
                              <span className="text-2xl">{def.icon}</span>
                              <div>
                                <div className="font-bold text-sm text-amber-100">
                                  {def.nameTh} x{l.item.quantity}
                                </div>
                                <div className="text-[11px] text-stone-400">ผู้ขาย: {l.sellerName}</div>
                                {renderTraitBadges(l.item)}
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <div className="text-right">
                                <div className="font-bold text-amber-300">{l.priceShells.toLocaleString()} Shells</div>
                              </div>
                              {isMine ? (
                                <button
                                  onClick={() => props.onCancelMarket(l.id)}
                                  className="px-3 py-1.5 rounded-lg bg-stone-700 hover:bg-stone-600 text-xs font-bold"
                                >
                                  ยกเลิก
                                </button>
                              ) : (
                                <button
                                  onClick={() => props.onBuyMarket(l.id)}
                                  className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs font-bold text-white"
                                >
                                  ซื้อเลย
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-2">
                  {props.tradeOffers.length === 0 ? (
                    <div className="text-center py-10 text-stone-500 text-sm">
                      ไม่มีคำขอเทรด P2P ที่ค้างอยู่ — ส่งคำขอเทรดให้เพื่อนได้จากหน้าต่างกระเป๋า
                    </div>
                  ) : (
                    props.tradeOffers.map((o) => {
                      const def = itemsMap[o.itemSnapshot.itemId];
                      const incoming = o.toCharId === character.id;
                      return (
                        <div key={o.id} className="p-3 rounded-xl bg-black/40 border border-stone-700 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-xs font-bold text-sky-300">
                              {incoming ? `ได้รับคำขอจาก ${o.fromName}` : `ส่งคำขอถึง ${o.toName}`}
                            </div>
                            <div className="text-sm font-bold text-parchment mt-0.5">
                              {def?.icon} {def?.nameTh} x{o.itemSnapshot.quantity} ↔ {o.requestShells} Shells
                            </div>
                            {renderTraitBadges(o.itemSnapshot)}
                          </div>
                          <div className="flex gap-2">
                            {incoming && (
                              <button
                                onClick={() => props.onRespondTrade(o.id, true)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs font-bold"
                              >
                                ยืนยันเทรด
                              </button>
                            )}
                            <button
                              onClick={() => props.onRespondTrade(o.id, false)}
                              className="px-3 py-1.5 rounded-lg bg-red-900/70 hover:bg-red-800 text-xs font-bold"
                            >
                              {incoming ? 'ปฏิเสธ' : 'ยกเลิก'}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}

          {/* === CASH SHOP PANEL === */}
          {activePanel === 'shop' && props.shopState && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-amber-950/30 border border-amber-700/50 text-xs">
                <div>
                  เพชรของคุณ: <span className="font-bold text-amber-300 text-sm">💎 {character.amber.toLocaleString()} Amber</span>
                </div>
                <div className="flex items-center gap-2">
                  <span>สกินที่ปลดล็อก:</span>
                  {props.shopState.unlockedSkins.map((sk) => (
                    <button
                      key={sk}
                      onClick={() => props.onEquipSkin(sk)}
                      className={`px-2.5 py-1 rounded border text-[11px] font-bold capitalize ${
                        character.skin === sk ? 'bg-amber-600 border-amber-300 text-white' : 'bg-black/50 border-stone-700 text-stone-300'
                      }`}
                    >
                      {sk} {character.skin === sk ? '✓' : ''}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {props.shopState.packages.map((pkg) => {
                  const alreadyBought = pkg.oneTimeOnly && props.shopState!.purchasedOneTime.includes(pkg.id);
                  const skinOwned = pkg.skinUnlock && props.shopState!.unlockedSkins.includes(pkg.skinUnlock);
                  const disabled = Boolean(alreadyBought || skinOwned);

                  return (
                    <div key={pkg.id} className="p-4 rounded-xl bg-black/45 border border-stone-700/80 flex flex-col justify-between relative">
                      {pkg.badge && (
                        <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-amber-600 text-[10px] font-bold text-white">
                          {pkg.badge}
                        </span>
                      )}
                      <div>
                        <div className="font-bold text-amber-100 pr-16">{pkg.nameTh}</div>
                        <p className="text-xs text-stone-400 mt-1.5">{pkg.description}</p>
                      </div>
                      <button
                        disabled={disabled}
                        onClick={() => props.onPurchasePack(pkg.id)}
                        className="mt-3.5 w-full py-2 rounded-lg bg-gradient-to-b from-amber-600 to-amber-800 hover:from-amber-500 hover:to-amber-700 text-xs font-bold text-white disabled:opacity-40"
                      >
                        {alreadyBought
                          ? 'ซื้อไปแล้ว'
                          : skinOwned
                          ? 'มีสกินนี้แล้ว'
                          : pkg.priceThb
                          ? `เติมเงิน ฿${pkg.priceThb} (โหมดทดสอบ)`
                          : `ซื้อด้วย 💎 ${pkg.priceAmber} Amber`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* === ISLANDS PANEL === */}
          {activePanel === 'islands' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {props.islands.map((isl) => {
                const current = character.islandId === isl.id;
                return (
                  <div
                    key={isl.id}
                    className={`p-4 rounded-xl border flex flex-col justify-between ${
                      current ? 'bg-amber-950/40 border-amber-400' : 'bg-black/45 border-stone-700'
                    }`}
                  >
                    <div>
                      <div className="text-xs uppercase tracking-wider text-amber-400 font-bold">
                        {isl.type === 'home' ? 'Safe Sanctuary' : `Wild Island • Lv.${isl.minLevel}–${isl.maxLevel}`}
                      </div>
                      <div className="font-bold text-base text-parchment mt-1">{isl.nameTh}</div>
                      <p className="text-xs text-stone-400 mt-2">{isl.description}</p>
                    </div>
                    <button
                      disabled={current}
                      onClick={() => {
                        props.onTravel(isl.id);
                        onClose();
                      }}
                      className="mt-4 w-full py-2 rounded-lg dst-button text-xs font-bold text-amber-100 disabled:opacity-40"
                    >
                      {current ? 'อยู่ที่เกาะนี้แล้ว' : 'เดินทางไปเกาะนี้'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
