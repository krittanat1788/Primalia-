import type { StarterItem, StarterPath, StarterSkin } from '../../../shared/src/types.js';

/** One of these is free with a new character; the others are sold in the shop. */
export const STARTER_SKINS: StarterSkin[] = [
  { id: 'default', nameTh: 'ผู้รอดชีวิต' },
  { id: 'hunter', nameTh: 'นักล่ากระดูก' },
  { id: 'plague', nameTh: 'หมออีกา' },
];

/** What everybody starts with, whatever the path. */
export const STARTER_ITEMS: StarterItem[] = [
  { itemId: 'stone_axe', quantity: 1, equip: 'tool' },
  { itemId: 'bone_spear', quantity: 1, equip: 'weapon' },
  { itemId: 'berry', quantity: 8 },
  { itemId: 'healing_salve', quantity: 3 },
  { itemId: 'campfire_kit', quantity: 1 },
];

/**
 * Not a class: a path only places the points of level 1 (3 stat points, 1 ability point) and adds a few items.
 * All of it can be placed anew with a reset.
 */
export const STARTER_PATHS: StarterPath[] = [
  {
    id: 'hunter',
    nameTh: 'นักล่า',
    descriptionTh: 'ตีแรง มีเกราะ พร้อมสู้ตั้งแต่ต้น',
    stats: { power: 3 },
    abilities: { smash: 1 },
    items: [
      { itemId: 'leather_vest', quantity: 1, equip: 'armor' },
      { itemId: 'healing_salve', quantity: 2 },
    ],
  },
  {
    id: 'explorer',
    nameTh: 'นักสำรวจ',
    descriptionTh: 'เดินเร็ว หนีเก่ง มีไฟไว้เดินกลางคืน',
    stats: { agility: 3 },
    abilities: { dash: 1 },
    items: [
      { itemId: 'torch', quantity: 1, equip: 'light' },
      { itemId: 'roasted_meat', quantity: 5 },
    ],
  },
  {
    id: 'crafter',
    nameTh: 'ช่าง',
    descriptionTh: 'เก็บของไวและได้มาก เริ่มคราฟต์ได้ทันที',
    stats: { craft: 3 },
    abilities: { sweep: 1 },
    items: [
      { itemId: 'workbench_kit', quantity: 1 },
      { itemId: 'fiber', quantity: 10 },
      { itemId: 'leather', quantity: 4 },
    ],
  },
];
