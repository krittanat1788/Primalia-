import React, { useState } from 'react';
import { Dumbbell, Hammer, ShoppingBag, Store, Bot, Map, Wrench, Crown, ArrowLeftRight, Zap } from 'lucide-react';
import type {
  AbilityDef,
  AbilityId,
  AutoFarmConfig,
  AutoFarmTarget,
  CharacterState,
  CharacterStats,
  InventoryItem,
  IslandDef,
  ItemDef,
  MarketListing,
  P2PTradeOffer,
  RecipeDef,
  ShopPackage,
  StatDef,
  TraitDef,
} from '../../../shared/src/types';
import { isHotbarItem, slotHolds, type HotbarSlots } from './Hotbar';
import { ItemIcon } from './ItemIcon';
import type { AbilitySlots } from './AbilityBar';
import { AbilityPanel, type AbilityAdds } from './AbilityPanel';
import { AutoFarmPanel } from './AutoFarmPanel';
import { GameWindow } from './GameWindow';
import { StatsPanel } from './StatsPanel';

export type PanelId = 'stats' | 'abilities' | 'bag' | 'craft' | 'autofarm' | 'market' | 'shop' | 'islands';

const WINDOWS: Record<PanelId, { Icon: typeof Hammer; width: number; defaultX: number }> = {
  stats: { Icon: Dumbbell, width: 480, defaultX: 0.42 },
  abilities: { Icon: Zap, width: 700, defaultX: 0.5 },
  bag: { Icon: ShoppingBag, width: 600, defaultX: 0.97 },
  craft: { Icon: Hammer, width: 560, defaultX: 0.03 },
  autofarm: { Icon: Bot, width: 640, defaultX: 0.1 },
  market: { Icon: Store, width: 660, defaultX: 0.4 },
  shop: { Icon: Crown, width: 640, defaultX: 0.6 },
  islands: { Icon: Map, width: 640, defaultX: 0.5 },
};

interface PanelsProps {
  panel: PanelId;
  zIndex: number;
  onFocus: () => void;
  onClose: () => void;
  character: CharacterState;
  inventory: InventoryItem[];
  itemsMap: Record<string, ItemDef>;
  traitsMap: Record<string, TraitDef>;
  recipes: RecipeDef[];
  islands: IslandDef[];
  autoFarmTargets: AutoFarmTarget[];
  stats: StatDef[];
  abilities: AbilityDef[];
  abilitySlots: AbilitySlots;
  marketListings: MarketListing[];
  tradeOffers: P2PTradeOffer[];
  shopState: { packages: ShopPackage[]; testPurchases: boolean; purchasedOneTime: string[]; unlockedSkins: string[] } | null;
  hotbarSlots: HotbarSlots;
  onAssignHotbar: (index: number, item: InventoryItem | null) => void;
  onAllocateStats: (adds: CharacterStats) => Promise<boolean>;
  onResetStats: () => void;
  onAssignAbility: (index: number, id: AbilityId | null) => void;
  onLearnAbilities: (adds: AbilityAdds) => Promise<boolean>;
  onResetAbilities: () => void;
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
  const { panel: activePanel, onClose, character, inventory, itemsMap, traitsMap } = props;
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [sellPrice, setSellPrice] = useState('50');
  const [tradeTarget, setTradeTarget] = useState('');
  const [tradeShells, setTradeShells] = useState('0');
  const [marketTab, setMarketTab] = useState<'auction' | 'p2p'>('auction');
  const [marketSearch, setMarketSearch] = useState('');
  const [marketCat, setMarketCat] = useState('all');

  const { Icon, width, defaultX } = WINDOWS[activePanel];
  const titles: Record<PanelId, string> = {
    stats: `สเตตัส (Lv.${character.level})`,
    abilities: 'สกิล',
    bag: `กระเป๋า & อุปกรณ์ (${inventory.length}/${character.bagSlots})`,
    craft: `โต๊ะคราฟต์สืบทอด Trait (Craft Lv.${character.skills.craft.level})`,
    autofarm: 'ตั้งค่า Auto-Farm',
    market: 'ตลาดกลาง & เทรดผู้เล่น',
    shop: 'ร้านค้าเติมเงิน & แพคเกจ',
    islands: 'แผนที่เกาะ (Island Hopping)',
  };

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
    <GameWindow
      id={activePanel}
      title={titles[activePanel]}
      icon={<Icon className="w-5 h-5 shrink-0" />}
      width={width}
      defaultX={defaultX}
      zIndex={props.zIndex}
      onFocus={props.onFocus}
      onClose={onClose}
    >
          {activePanel === 'stats' && (
            <StatsPanel character={character} stats={props.stats} onAllocate={props.onAllocateStats} onReset={props.onResetStats} />
          )}

          {activePanel === 'abilities' && (
            <AbilityPanel
              character={character}
              abilities={props.abilities}
              slots={props.abilitySlots}
              onAssign={props.onAssignAbility}
              onLearn={props.onLearnAbilities}
              onReset={props.onResetAbilities}
            />
          )}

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
                        <ItemIcon def={def} size={44} />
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
                      <ItemIcon def={selectedDef} size={60} />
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
                      {['weapon', 'tool', 'armor', 'light'].includes(selectedDef.category) && (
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

                      {isHotbarItem(selectedDef) && (
                        <div>
                          <div className="text-[11px] font-semibold text-amber-300 mb-1">ตั้งคีย์ลัด</div>
                          <div className="grid grid-cols-8 gap-1">
                            {props.hotbarSlots.map((slot, i) => {
                              const here = slotHolds(slot, selectedItem, selectedDef);
                              return (
                                <button
                                  key={i}
                                  onClick={() => props.onAssignHotbar(i, here ? null : selectedItem)}
                                  title={here ? 'เอาออกจากช่องนี้' : slot ? `แทนที่ ${itemsMap[slot.itemId]?.nameTh ?? ''}` : 'ช่องว่าง'}
                                  className={`py-1 rounded border text-xs font-bold ${
                                    here
                                      ? 'bg-amber-600 border-amber-300 text-white'
                                      : slot
                                      ? 'bg-stone-800 border-stone-500 text-stone-200 hover:border-amber-400'
                                      : 'bg-black/40 border-stone-700 text-stone-500 hover:border-amber-400'
                                  }`}
                                >
                                  {i + 1}
                                </button>
                              );
                            })}
                          </div>
                        </div>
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
                          <ItemIcon def={resDef} size={48} />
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
                              className={`px-2 py-0.5 rounded text-[11px] border inline-flex items-center gap-1 ${
                                ok ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-200' : 'bg-red-950/40 border-red-800/60 text-red-300'
                              }`}
                            >
                              {ingDef && <ItemIcon def={ingDef} size={20} />} {ingDef?.nameTh} {have}/{ing.quantity}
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
            <AutoFarmPanel
              character={character}
              targets={props.autoFarmTargets}
              islands={props.islands}
              itemsMap={itemsMap}
              isVip={isVip}
              onUpdate={props.onUpdateAutoFarm}
            />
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
                      <option value="light">แสงสว่าง</option>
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
                              <ItemIcon def={def} size={48} />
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
                            <div className="text-sm font-bold text-parchment mt-0.5 flex items-center gap-1.5">
                              {def && <ItemIcon def={def} size={32} />} {def?.nameTh} x{o.itemSnapshot.quantity} ↔ {o.requestShells} Shells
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
                  const paymentClosed = Boolean(pkg.priceThb) && !props.shopState!.testPurchases;
                  const disabled = Boolean(alreadyBought || skinOwned || paymentClosed);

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
                          : paymentClosed
                          ? `฿${pkg.priceThb} — ยังไม่เปิดให้บริการ`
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
    </GameWindow>
  );
};
