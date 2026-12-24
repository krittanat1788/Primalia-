import React, { useEffect, useLayoutEffect, useRef } from 'react';
import * as PIXI from 'pixi.js';
import type { FloatingTextEvent, ResourceNodeState, WorldActionEvent, WorldSnapshot } from '../../../shared/src/types';
import { drawAbilityBurst, drawAura } from './abilityFx';
import {
  createMobSprite,
  createPlayerSprite,
  createResourceSprite,
  createStructureSprite,
  createTorchSprite,
  drawFlame,
  getGroundTexture,
  preloadGameSprites,
} from './dstSprites';
import { angleTo, DirectionalSprite } from './directionalSprite';
import { getDarkness, getLights, getVisibility, isVisible, paintDarkness } from './nightLight';
import { drawHills, drawIsland, SEA_COLOR } from './islandGround';
import { GroundTiles } from './groundTiles';
import { Motion } from './motion';

const HALF_TURN_SECONDS = 0.25;
const ATTACK_SECONDS = 0.32;
const MOVING_SPEED = 20; // pixels per second; anything slower stands still
const DARK_SCALE = 0.25; // the darkness is all soft gradients, so a small canvas is enough

const RESOURCE_CURSORS: Record<ResourceNodeState['type'], string> = {
  tree: 'chop',
  hardwood: 'chop',
  rock: 'mine',
  iron_ore: 'mine',
  berry_bush: 'harvest',
  fiber_plant: 'harvest',
};

interface WorldCanvasProps {
  snapshot: WorldSnapshot | null;
  selfCharId: string;
  floatingQueue: React.RefObject<FloatingTextEvent[]>; // emptied as they are shown
  actionQueue: React.RefObject<WorldActionEvent[]>;
  buildItemUid: string | null;
  onMove: (x: number, y: number, direct?: boolean) => void; // direct: steer that way, without finding a way round
  onInteract: (targetType: 'resource' | 'mob', targetId: string) => void;
  onBuildAt: (x: number, y: number) => void;
}

interface EntityAnimState {
  facing: number; // the way it wants to look: 0 = right, PI / 2 = towards the viewer
  heading: number; // the way it looks now; swings round to facing
  move: number; // 0 = idle .. 1 = walking
  walkPhase: number;
  lungeTimer: number; // 0..1
  lungeDirX: number;
  lungeDirY: number;
  hurtTimer: number; // 0..1
  dustTimer: number;
  initialized: boolean;
}

interface Particle {
  g: PIXI.Graphics;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

export const WorldCanvas: React.FC<WorldCanvasProps> = ({
  snapshot,
  selfCharId,
  floatingQueue,
  actionQueue,
  buildItemUid,
  onMove,
  onInteract,
  onBuildAt,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const snapshotRef = useRef<WorldSnapshot | null>(snapshot);
  const buildUidRef = useRef<string | null>(buildItemUid);
  const callbacksRef = useRef({ onMove, onInteract, onBuildAt });
  const motionRef = useRef(new Motion());

  snapshotRef.current = snapshot;
  buildUidRef.current = buildItemUid;
  callbacksRef.current = { onMove, onInteract, onBuildAt };

  useLayoutEffect(() => {
    if (snapshot) motionRef.current.add(snapshot, performance.now());
  }, [snapshot]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    let destroyed = false;
    const app = new PIXI.Application();

    const entityContainers = new Map<string, PIXI.Container>();
    const animStates = new Map<string, EntityAnimState>();
    const activeFloaters: { text: PIXI.Text; life: number }[] = [];
    const particles: Particle[] = [];
    const slashEffects: { g: PIXI.Graphics; life: number; speed: number }[] = [];

    const keysDown = new Set<string>(); // physical keys, so walking also works with a Thai keyboard layout
    let lastWasdSend = 0;
    let camX = 680;
    let camY = 520;
    let camInitialized = false;

    const getAnim = (key: string): EntityAnimState => {
      let st = animStates.get(key);
      if (!st) {
        st = {
          facing: Math.PI / 4,
          heading: Math.PI / 4,
          move: 0,
          walkPhase: Math.random() * Math.PI * 2,
          lungeTimer: 0,
          lungeDirX: 0,
          lungeDirY: 0,
          hurtTimer: 0,
          dustTimer: 0,
          initialized: false,
        };
        animStates.set(key, st);
      }
      return st;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      keysDown.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.code);
    };
    const releaseKeys = () => keysDown.clear(); // a key let go in another window is never reported here
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseKeys);

    (async () => {
      await app.init({
        resizeTo: el,
        backgroundColor: SEA_COLOR,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
      });
      if (destroyed) {
        app.destroy(true);
        return;
      }

      el.innerHTML = '';
      el.appendChild(app.canvas);

      await preloadGameSprites();
      if (destroyed) {
        app.destroy(true);
        return;
      }

      const worldLayer = new PIXI.Container();
      const groundContainer = new PIXI.Container();
      let ground: GroundTiles | null = null;
      app.canvas.addEventListener('webglcontextrestored', () => ground?.clear());
      const entitiesLayer = new PIXI.Container();
      entitiesLayer.sortableChildren = true;
      const fxLayer = new PIXI.Container();

      worldLayer.addChild(groundContainer, entitiesLayer, fxLayer);

      // Dusk tint, and the night with holes burnt into it by fires
      const nightOverlay = new PIXI.Graphics();
      const darkCanvas = document.createElement('canvas');
      const darkCtx = darkCanvas.getContext('2d')!;
      const darkTexture = PIXI.Texture.from(darkCanvas);
      const darkSprite = new PIXI.Sprite(darkTexture);
      app.stage.addChild(worldLayer, nightOverlay, darkSprite);

      let renderedIslandId = '';

      const spawnParticles = (x: number, y: number, color: number, count: number, speed = 2.4) => {
        for (let i = 0; i < count; i++) {
          const g = new PIXI.Graphics();
          const radius = 2 + Math.random() * 2.8;
          g.circle(0, 0, radius).fill({ color, alpha: 0.85 });
          g.x = x + (Math.random() - 0.5) * 10;
          g.y = y + (Math.random() - 0.5) * 10;
          fxLayer.addChild(g);
          const angle = Math.random() * Math.PI * 2;
          const mag = (0.4 + Math.random() * 0.9) * speed;
          particles.push({
            g,
            vx: Math.cos(angle) * mag,
            vy: Math.sin(angle) * mag - 0.8,
            life: 0.35 + Math.random() * 0.25,
            maxLife: 0.6,
          });
        }
      };

      const spawnSlash = (x: number, y: number, angle: number, color: number) => {
        const g = new PIXI.Graphics();
        g.arc(0, 0, 32, -0.9, 0.9).stroke({ color, width: 5, alpha: 0.95 });
        g.arc(0, 0, 26, -0.7, 0.7).stroke({ color: 0xffffff, width: 2.5, alpha: 0.9 });
        g.x = x;
        g.y = y - 24;
        g.rotation = angle;
        fxLayer.addChild(g);
        slashEffects.push({ g, life: 1, speed: 6.5 });
      };

      const spawnAbility = (act: WorldActionEvent, c: PIXI.Container) => {
        const g = act.ability ? drawAbilityBurst(act.ability) : null;
        if (g) {
          const atTarget = act.ability === 'smash';
          g.position.set(atTarget ? act.targetX : c.x, atTarget ? act.targetY - 24 : c.y - 6);
          fxLayer.addChild(g);
          slashEffects.push({ g, life: 1, speed: 2.6 });
        }
        spawnParticles(c.x, c.y - 4, 0x8c7a62, 10, 3);
      };

      // What a click at this world position would interact with; mobs win over resources,
      // and those hidden by the dark can be neither pointed at nor clicked
      const pickTarget = (
        snap: WorldSnapshot,
        worldX: number,
        worldY: number
      ): { type: 'mob' | 'resource'; id: string; cursor: string } | null => {
        for (const m of snap.mobs) {
          if (!m.dead && Math.hypot(m.x - worldX, m.y - worldY) < 44 && isVisible(snap, m.x, m.y)) {
            return { type: 'mob', id: m.id, cursor: 'attack' };
          }
        }
        for (const r of snap.resources) {
          if (!r.depleted && Math.hypot(r.x - worldX, r.y - worldY) < 46) {
            return { type: 'resource', id: r.id, cursor: RESOURCE_CURSORS[r.type] };
          }
        }
        return null;
      };

      // Runs every frame, since mobs and the camera move under a still mouse
      let pointer: { x: number; y: number } | null = null;
      const updateCursor = (snap: WorldSnapshot) => {
        let cursor = 'default';
        if (buildUidRef.current) {
          cursor = 'build';
        } else if (pointer) {
          const target = pickTarget(snap, pointer.x - worldLayer.x, pointer.y - worldLayer.y);
          if (target) cursor = target.cursor;
        }
        if (el.dataset.cursor !== cursor) el.dataset.cursor = cursor;
      };

      // Click handling on canvas
      app.stage.eventMode = 'static';
      app.stage.hitArea = app.screen;
      app.stage.on('pointermove', (e) => {
        pointer = { x: e.global.x, y: e.global.y };
      });
      app.stage.on('pointerdown', (e) => {
        const snap = snapshotRef.current;
        if (!snap) return;
        const worldX = e.global.x - worldLayer.x;
        const worldY = e.global.y - worldLayer.y;

        if (buildUidRef.current) {
          callbacksRef.current.onBuildAt(worldX, worldY);
          return;
        }

        const target = pickTarget(snap, worldX, worldY);
        if (target) {
          callbacksRef.current.onInteract(target.type, target.id);
          return;
        }
        callbacksRef.current.onMove(worldX, worldY);
      });

      let hills: PIXI.Container[] = [];
      const drawGround = (snap: WorldSnapshot) => {
        for (const old of hills) old.destroy({ children: true });
        ground?.destroy();
        const groundTex = getGroundTexture(snap.island.biome);
        ground = new GroundTiles(app.renderer, drawIsland(snap.island, groundTex));
        groundContainer.addChild(ground);
        hills = drawHills(snap.island, groundTex);
        if (hills.length > 0) entitiesLayer.addChild(...hills);
      };

      // A wide island holds far more than one screen of things, so skip what nobody can see
      const hideOffScreen = (c: PIXI.Container): boolean => {
        const x = c.x + worldLayer.x;
        const y = c.y + worldLayer.y;
        c.visible = x > -120 && y > -40 && x < app.screen.width + 120 && y < app.screen.height + 180;
        return c.visible;
      };

      const moveTo = (c: PIXI.Container, anim: EntityAnimState, place: { x: number; y: number }, stillStep: number) => {
        const dx = place.x - c.x;
        const dy = place.y - c.y;
        const isMoving = Math.hypot(dx, dy) > stillStep;
        if (isMoving) anim.facing = Math.atan2(dy, dx);
        c.position.copyFrom(place);
        c.zIndex = c.y;
        return { travelled: Math.hypot(dx, dy), isMoving };
      };

      const animateBody = (
        c: PIXI.Container,
        anim: EntityAnimState,
        isMoving: boolean,
        travelled: number,
        dtSec: number,
        t: number,
        strideLength: number
      ) => {
        const visual = c.getChildByName('visual');
        if (!hideOffScreen(c) || !(visual instanceof DirectionalSprite)) return;

        // Swing round through the views in between
        const turnStep = (Math.PI * dtSec) / HALF_TURN_SECONDS;
        anim.heading += Math.max(-turnStep, Math.min(turnStep, angleTo(anim.heading, anim.facing)));

        // Ease between idle and walking so starts and stops don't pop
        const ease = 1 - Math.exp(-12 * dtSec);
        anim.move += ((isMoving ? 1 : 0) - anim.move) * ease;
        // Steps follow the distance covered, so feet don't slide
        anim.walkPhase += travelled / strideLength;

        const breath = Math.sin(t * 2.4 + c.x * 0.05) * (1 - anim.move);

        let offsetX = 0;
        let offsetY = 4;
        let rot = 0;
        let strike = 0;
        const sx = 1 - breath * 0.012;
        const sy = 1 + breath * 0.02;

        // Attack / Gather lunge animation
        if (anim.lungeTimer > 0) {
          anim.lungeTimer = Math.max(0, anim.lungeTimer - dtSec / ATTACK_SECONDS);
          // Draw back, strike forward, recover
          const done = 1 - anim.lungeTimer;
          strike = done < 0.25 ? -0.7 * Math.sin((done / 0.25) * Math.PI) : Math.sin(((done - 0.25) / 0.75) * Math.PI);
          const curve = Math.sin(anim.lungeTimer * Math.PI);
          offsetX += anim.lungeDirX * curve * 16;
          offsetY += anim.lungeDirY * curve * 12 - curve * 3;
        }

        // Hit / Hurt recoil shake + flash
        if (anim.hurtTimer > 0) {
          anim.hurtTimer = Math.max(0, anim.hurtTimer - dtSec * 4.8);
          const shake = Math.sin(anim.hurtTimer * Math.PI * 6) * anim.hurtTimer;
          offsetX += shake * 9;
          rot += shake * 0.16;
          visual.tint = anim.hurtTimer > 0.5 ? 0xff9b9b : 0xffffff;
        } else {
          visual.tint = 0xffffff;
        }

        visual.x = offsetX;
        visual.y = offsetY;
        visual.rotation = rot;
        visual.pose({ heading: anim.heading, walkPhase: anim.walkPhase, move: anim.move, strike, time: t + c.x * 0.02 });
        visual.stretch(sx, sy);
      };

      app.ticker.add((ticker) => {
        const snap = snapshotRef.current;
        if (!snap) return;

        const dtSec = Math.min(0.05, ticker.deltaMS / 1000);
        const now = performance.now();
        const t = now * 0.001;
        // The time this frame was due; the code itself may start a little late
        const placeOf = motionRef.current.at(ticker.lastTime + ticker.elapsedMS);
        const stillStep = (MOVING_SPEED * ticker.deltaMS) / 1000;

        if (renderedIslandId !== snap.island.id) {
          renderedIslandId = snap.island.id;
          camInitialized = false;
          drawGround(snap);
          for (const c of entityContainers.values()) {
            entitiesLayer.removeChild(c);
            c.destroy({ children: true });
          }
          entityContainers.clear();
          animStates.clear();
        }

        // Process queued combat/gather action animations
        const actions = actionQueue.current!;
        while (actions.length > 0) {
          const act = actions.shift()!;
          // Trigger actor lunge
          for (const [key, c] of entityContainers.entries()) {
            const isActor =
              (act.actorType === 'player' && key.startsWith(`player_${act.actorId}_`)) ||
              (act.actorType === 'mob' && key === `mob_${act.actorId}`);
            if (isActor && act.kind === 'ability') {
              spawnAbility(act, c);
            } else if (isActor) {
              const anim = getAnim(key);
              const dx = act.targetX - c.x;
              const dy = act.targetY - c.y;
              const dist = Math.max(1, Math.hypot(dx, dy));
              anim.lungeTimer = 1;
              anim.lungeDirX = dx / dist;
              anim.lungeDirY = dy / dist;
              if (dist > 2) anim.facing = Math.atan2(dy, dx);

              const angle = Math.atan2(dy, dx);
              spawnSlash(
                act.targetX,
                act.targetY,
                angle,
                act.kind === 'gather' ? 0xfde68a : act.actorType === 'mob' ? 0xf87171 : 0xfbbf24
              );
              spawnParticles(
                act.targetX,
                act.targetY - 22,
                act.kind === 'gather' ? 0xd6b485 : 0xfca5a5,
                6,
                3.2
              );
            }

            // Trigger target hurt shake
            const isTarget =
              (act.targetType === 'mob' && key === `mob_${act.targetId}`) ||
              (act.targetType === 'resource' && key === `res_${act.targetId}`) ||
              (act.targetType === 'player' && key.startsWith(`player_${act.targetId}_`));
            if (isTarget) {
              getAnim(key).hurtTimer = 1;
            }
          }
        }

        // WASD movement
        const me = snap.players.find((p) => p.id === selfCharId);
        if (me && now - lastWasdSend > 95) {
          let dx = 0;
          let dy = 0;
          if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) dy -= 1;
          if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) dy += 1;
          if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) dx -= 1;
          if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) dx += 1;
          if (dx !== 0 || dy !== 0) {
            lastWasdSend = now;
            const len = Math.hypot(dx, dy);
            callbacksRef.current.onMove(me.x + (dx / len) * 140, me.y + (dy / len) * 140, true);
          }
        }

        const seenIds = new Set<string>();

        // Sync structures
        for (const s of snap.structures) {
          const key = `struct_${s.id}`;
          seenIds.add(key);
          let c = entityContainers.get(key);
          if (!c) {
            c = createStructureSprite(s.type);
            const label = new PIXI.Text({
              text: s.nameTh,
              style: { fontSize: 11, fill: '#f5e6c8', stroke: { color: '#120e0b', width: 3 } },
            });
            label.anchor.set(0.5, 0);
            label.y = 10;
            c.addChild(label);
            entitiesLayer.addChild(c);
            entityContainers.set(key, c);
          }
          c.x = s.x;
          c.y = s.y;
          c.zIndex = s.y;
          // Gentle campfire flicker pulse
          if (s.type === 'campfire') {
            const visual = c.getChildByName('visual') as PIXI.Sprite | null;
            if (visual) {
              const bs: number = (visual as any).baseScale || 1;
              visual.scale.set(bs * (1 + Math.sin(t * 9) * 0.03), bs * (1 + Math.cos(t * 11) * 0.04));
            }
          }
        }

        // Sync resources (with hit wobble when chopped/mined!)
        for (const r of snap.resources) {
          const key = `res_${r.id}`;
          if (r.depleted) continue;
          seenIds.add(key);
          let c = entityContainers.get(key);
          if (!c) {
            c = createResourceSprite(r.type);
            entitiesLayer.addChild(c);
            entityContainers.set(key, c);
          }
          c.x = r.x;
          c.y = r.y;
          c.zIndex = r.y;
          if (!hideOffScreen(c)) continue;

          const anim = getAnim(key);
          const visual = c.getChildByName('visual') as PIXI.Sprite | null;
          if (visual) {
            if (anim.hurtTimer > 0) {
              anim.hurtTimer = Math.max(0, anim.hurtTimer - dtSec * 5);
              const shake = Math.sin(anim.hurtTimer * Math.PI * 6) * anim.hurtTimer;
              visual.rotation = shake * 0.14;
              visual.x = shake * 6;
            } else {
              // Subtle gentle wind sway for trees/plants
              visual.rotation =
                r.type === 'tree' || r.type === 'hardwood' || r.type === 'fiber_plant'
                  ? Math.sin(t * 1.6 + r.x * 0.03) * 0.025
                  : 0;
              visual.x = 0;
            }
          }
        }

        // Sync mobs
        for (const m of snap.mobs) {
          if (m.dead) continue;
          const key = `mob_${m.id}`;
          seenIds.add(key);
          let c = entityContainers.get(key);
          const anim = getAnim(key);
          if (!c) {
            c = createMobSprite(m.defId);
            const nameTxt = new PIXI.Text({
              text: `Lv.${m.level} ${m.nameTh}`,
              style: { fontSize: 11, fill: m.isNightMob ? '#e879f9' : '#fca5a5', stroke: { color: '#120e0b', width: 3 } },
            });
            nameTxt.anchor.set(0.5, 1);
            nameTxt.y = m.defId === 'wildwood_raptor' || m.defId === 'shadow_stalker' ? -98 : -74;
            const hpBg = new PIXI.Graphics();
            hpBg.name = 'hpBar';
            const huntMark = new PIXI.Text({
              text: '!',
              style: { fontSize: 30, fontWeight: 'bold', fill: '#ef4444', stroke: { color: '#120e0b', width: 5 } },
            });
            huntMark.name = 'huntMark';
            huntMark.anchor.set(0.5, 1);
            huntMark.y = nameTxt.y - 12;
            huntMark.visible = false;
            c.addChild(nameTxt, hpBg, huntMark);
            entitiesLayer.addChild(c);
            entityContainers.set(key, c);
            c.position.copyFrom(placeOf(m));
            if (!anim.initialized) anim.facing = anim.heading = Math.random() * Math.PI * 2;
            anim.initialized = true;
          }

          const { travelled, isMoving } = moveTo(c, anim, placeOf(m), stillStep);
          c.alpha = getVisibility(snap, c.x, c.y);
          c.visible = c.alpha > 0.02;
          const prey = m.targetPlayerId && !isMoving && snap.players.find((p) => p.id === m.targetPlayerId);
          if (prey) anim.facing = Math.atan2(prey.y - m.y, prey.x - m.x);
          animateBody(c, anim, isMoving, travelled, dtSec, t, m.defId === 'wildwood_raptor' ? 11 : m.defId === 'compysaur' ? 9 : 6.5);

          // It has seen the player: pops up large, then keeps beating while the hunt is on
          const huntMark = c.getChildByName('huntMark') as PIXI.Text;
          const hunted = m.targetPlayerId === selfCharId;
          if (hunted) {
            const rest = 1 + Math.sin(t * 9) * 0.08;
            huntMark.scale.set(huntMark.visible ? huntMark.scale.x + (rest - huntMark.scale.x) * Math.min(1, dtSec * 8) : 2.2);
          }
          huntMark.visible = hunted;

          const hpBar = c.getChildByName('hpBar') as PIXI.Graphics;
          if (hpBar) {
            hpBar.clear();
            const pct = Math.max(0, m.hp / m.maxHp);
            const barY = m.defId === 'wildwood_raptor' || m.defId === 'shadow_stalker' ? -95 : -71;
            // Uneven ink outline with a painted red fill
            hpBar.poly([-23, barY, -8, barY - 1.5, 10, barY - 0.5, 23, barY - 1.5, 25, barY + 3, 22, barY + 7.5, 5, barY + 6.5, -12, barY + 7.5, -25, barY + 6]).fill(0x15100c);
            hpBar.rect(-21, barY + 1, 42 * pct, 4).fill(0xa82a20);
            hpBar.rect(-21, barY + 1, 42 * pct, 1.3).fill(0xd9604a);
          }
        }

        // Sync players
        let selfContainer: PIXI.Container | null = null;
        for (const p of snap.players) {
          const key = `player_${p.id}_${p.skin}`;
          seenIds.add(key);
          let c = entityContainers.get(key);
          const anim = getAnim(key);
          if (!c) {
            c = createPlayerSprite(p.skin, p.id === selfCharId);
            const autoRing = new PIXI.Graphics();
            autoRing.name = 'autoRing';
            c.addChildAt(autoRing, 0);
            const aura = new PIXI.Graphics();
            aura.name = 'aura';
            c.addChild(aura);

            const nameTxt = new PIXI.Text({
              text: `Lv.${p.level} ${p.name}`,
              style: {
                fontSize: 12,
                fontWeight: 'bold',
                fill: p.id === selfCharId ? '#fde68a' : '#e2e8f0',
                stroke: { color: '#120e0b', width: 3.5 },
              },
            });
            nameTxt.anchor.set(0.5, 1);
            nameTxt.y = -90;
            c.addChild(nameTxt);
            entitiesLayer.addChild(c);
            entityContainers.set(key, c);
            c.position.copyFrom(placeOf(p));
            anim.initialized = true;
          }

          const { travelled, isMoving } = moveTo(c, anim, placeOf(p), stillStep);
          animateBody(c, anim, isMoving, travelled, dtSec, t, 11);

          let torch = c.getChildByName('torch') as PIXI.Container | null;
          if (torch && !p.torch) {
            torch.destroy({ children: true });
            torch = null;
          } else if (!torch && p.torch) {
            torch = createTorchSprite();
            c.addChild(torch);
          }
          const body = c.getChildByName('visual');
          const hand = body instanceof DirectionalSprite && body.hand();
          if (torch && body && hand) {
            torch.position.copyFrom(hand.at);
            torch.rotation = body.rotation + Math.max(-0.45, Math.min(0.45, hand.at.x * 0.03)); // leans away from the body
            if (hand.inFront !== c.getChildIndex(torch) > c.getChildIndex(body)) c.addChildAt(torch, c.getChildIndex(body));
            const flame = torch.getChildByName('flame') as PIXI.Graphics;
            flame.visible = snap.dayPhase !== 'day';
            flame.rotation = -torch.rotation; // fire always rises
            if (flame.visible) drawFlame(flame, t + p.x * 0.01);
          }

          const ring = c.getChildByName('autoRing') as PIXI.Graphics;
          if (ring) {
            ring.clear();
            if (p.autoFarming) {
              ring.ellipse(0, 4, 28 + Math.sin(t * 6) * 3, 13).stroke({ color: 0xf59e0b, width: 2.5, alpha: 0.85 });
            }
          }

          drawAura(c.getChildByName('aura') as PIXI.Graphics, p.effects, t, anim.heading);

          if (p.id === selfCharId) {
            selfContainer = c;
          }
        }

        // Remove stale entities
        for (const [key, c] of entityContainers.entries()) {
          if (!seenIds.has(key)) {
            entitiesLayer.removeChild(c);
            c.destroy({ children: true });
            entityContainers.delete(key);
            animStates.delete(key);
          }
        }

        // Smooth camera follow self's interpolated visual position (eliminates camera jitter!)
        if (selfContainer) {
          // Sent back to camp or the like: be there at once rather than sweep across the island
          const far = Math.hypot(selfContainer.x - camX, selfContainer.y - camY) > app.screen.width / 2;
          if (!camInitialized || far) {
            camX = selfContainer.x;
            camY = selfContainer.y;
            camInitialized = true;
          } else {
            const camLerp = 1 - Math.exp(-9 * dtSec);
            camX += (selfContainer.x - camX) * camLerp;
            camY += (selfContainer.y - camY) * camLerp;
          }
        }
        const { resolution } = app.renderer;
        worldLayer.x = Math.round((app.screen.width / 2 - camX) * resolution) / resolution;
        worldLayer.y = Math.round((app.screen.height / 2 - camY) * resolution) / resolution;
        ground?.show(-worldLayer.x, -worldLayer.y, app.screen.width, app.screen.height);
        updateCursor(snap);

        // Update particles
        for (let i = particles.length - 1; i >= 0; i--) {
          const pt = particles[i];
          pt.g.x += pt.vx;
          pt.g.y += pt.vy;
          pt.vy += 0.08;
          pt.life -= dtSec;
          pt.g.alpha = Math.max(0, pt.life / pt.maxLife);
          if (pt.life <= 0) {
            fxLayer.removeChild(pt.g);
            pt.g.destroy();
            particles.splice(i, 1);
          }
        }

        // Update slash arcs
        for (let i = slashEffects.length - 1; i >= 0; i--) {
          const sl = slashEffects[i];
          sl.life -= dtSec * sl.speed;
          sl.g.alpha = Math.max(0, sl.life);
          sl.g.scale.set(1 + (1 - sl.life) * 0.35);
          if (sl.life <= 0) {
            fxLayer.removeChild(sl.g);
            sl.g.destroy();
            slashEffects.splice(i, 1);
          }
        }

        // Spawn floating combat/loot text
        const texts = floatingQueue.current!;
        while (texts.length > 0) {
          const ev = texts.shift()!;
          const txt = new PIXI.Text({
            text: ev.text,
            style: { fontSize: 14, fontWeight: 'bold', fill: ev.color, stroke: { color: '#100c09', width: 3.5 } },
          });
          txt.anchor.set(0.5);
          txt.x = ev.x;
          txt.y = ev.y;
          fxLayer.addChild(txt);
          activeFloaters.push({ text: txt, life: 1 });
        }

        for (let i = activeFloaters.length - 1; i >= 0; i--) {
          const f = activeFloaters[i];
          f.text.y -= 38 * dtSec;
          f.life -= 1.05 * dtSec;
          f.text.alpha = Math.max(0, f.life);
          if (f.life <= 0) {
            fxLayer.removeChild(f.text);
            f.text.destroy();
            activeFloaters.splice(i, 1);
          }
        }

        // Day / Dusk / Night atmospheric tint
        nightOverlay.clear();
        if (snap.dayPhase === 'dusk') {
          nightOverlay.rect(0, 0, app.screen.width, app.screen.height).fill({ color: 0x3b1d2e, alpha: 0.25 });
        }
        const darkness = getDarkness(snap);
        darkSprite.visible = darkness > 0;
        if (darkness > 0) {
          const { width, height } = app.screen;
          const w = Math.ceil(width * DARK_SCALE);
          const h = Math.ceil(height * DARK_SCALE);
          if (darkCanvas.width !== w || darkCanvas.height !== h) {
            darkTexture.source.resize(w, h);
            darkSprite.setSize(width, height);
          }
          paintDarkness(
            darkCtx,
            darkness,
            getLights(snap).map((l) => {
              // A carried light moves with the drawn character, not with the 20 Hz position
              const bearer = snap.players.find((p) => p.id === l.playerId);
              const c = bearer && entityContainers.get(`player_${bearer.id}_${bearer.skin}`);
              const x = c ? c.x : l.x;
              const y = c ? c.y - 30 : l.y;
              const r = c ? l.r * (1 + Math.sin(t * 9) * 0.012 + Math.sin(t * 14.3) * 0.01) : l.r;
              return { x: (x + worldLayer.x) * DARK_SCALE, y: (y + worldLayer.y) * DARK_SCALE, r: r * DARK_SCALE };
            })
          );
          darkTexture.source.update();
        }
      });
    })();

    return () => {
      destroyed = true;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseKeys);
      try {
        app.destroy(true);
      } catch {
        // ignore if init not finished
      }
    };
  }, [selfCharId]);

  return (
    <div className="relative w-full h-full overflow-hidden">
      <div ref={hostRef} className="world-canvas w-full h-full" />
      {buildItemUid && (
        <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg bg-amber-900/90 border border-amber-400 text-amber-100 text-sm font-semibold shadow-lg">
          โหมดก่อสร้าง: คลิกบนพื้นที่เกาะบ้านเพื่อวางสิ่งปลูกสร้าง
        </div>
      )}
    </div>
  );
};
