import React, { useEffect, useRef } from 'react';
import * as PIXI from 'pixi.js';
import type { FloatingTextEvent, WorldActionEvent, WorldSnapshot } from '../../../shared/src/types';
import {
  createMobSprite,
  createPlayerSprite,
  createResourceSprite,
  createStructureSprite,
  getGroundTexture,
  preloadGameSprites,
} from './dstSprites';
import { RiggedCutout } from './cutoutRig';

const TURN_SECONDS = 0.2;

interface WorldCanvasProps {
  snapshot: WorldSnapshot | null;
  selfCharId: string;
  floatingEvents: FloatingTextEvent[];
  actionEvents: WorldActionEvent[];
  buildItemUid: string | null;
  onMove: (x: number, y: number) => void;
  onInteract: (targetType: 'resource' | 'mob', targetId: string) => void;
  onBuildAt: (x: number, y: number) => void;
}

interface EntityAnimState {
  facing: number; // 1 = right, -1 = left
  headTurn: number; // 0 = right, 1 = left; the head leads a turn
  feetTurn: number; // same range, trails behind headTurn
  move: number; // 0 = idle .. 1 = walking
  depth: number; // 0 = sideways .. 1 = straight up/down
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
  floatingEvents,
  actionEvents,
  buildItemUid,
  onMove,
  onInteract,
  onBuildAt,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const snapshotRef = useRef<WorldSnapshot | null>(snapshot);
  const buildUidRef = useRef<string | null>(buildItemUid);
  const callbacksRef = useRef({ onMove, onInteract, onBuildAt });
  const floatingQueueRef = useRef<FloatingTextEvent[]>([]);
  const actionQueueRef = useRef<WorldActionEvent[]>([]);

  snapshotRef.current = snapshot;
  buildUidRef.current = buildItemUid;
  callbacksRef.current = { onMove, onInteract, onBuildAt };

  useEffect(() => {
    if (floatingEvents.length > 0) {
      floatingQueueRef.current.push(...floatingEvents);
    }
  }, [floatingEvents]);

  useEffect(() => {
    if (actionEvents.length > 0) {
      actionQueueRef.current.push(...actionEvents);
    }
  }, [actionEvents]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    let destroyed = false;
    const app = new PIXI.Application();

    const entityContainers = new Map<string, PIXI.Container>();
    const animStates = new Map<string, EntityAnimState>();
    const activeFloaters: { text: PIXI.Text; life: number }[] = [];
    const particles: Particle[] = [];
    const slashEffects: { g: PIXI.Graphics; life: number }[] = [];

    const keysDown = new Set<string>();
    let lastWasdSend = 0;
    let camX = 680;
    let camY = 520;
    let camInitialized = false;

    const getAnim = (key: string): EntityAnimState => {
      let st = animStates.get(key);
      if (!st) {
        st = {
          facing: 1,
          headTurn: 0,
          feetTurn: 0,
          move: 0,
          depth: 0,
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
      keysDown.add(e.key.toLowerCase());
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    (async () => {
      await app.init({
        resizeTo: el,
        backgroundColor: 0x161a12,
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
      const entitiesLayer = new PIXI.Container();
      entitiesLayer.sortableChildren = true;
      const fxLayer = new PIXI.Container();

      worldLayer.addChild(groundContainer, entitiesLayer, fxLayer);

      // Day/Night darkness overlay
      const nightOverlay = new PIXI.Graphics();
      app.stage.addChild(worldLayer, nightOverlay);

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
        slashEffects.push({ g, life: 1 });
      };

      // Click handling on canvas
      app.stage.eventMode = 'static';
      app.stage.hitArea = app.screen;
      app.stage.on('pointerdown', (e) => {
        const snap = snapshotRef.current;
        if (!snap) return;
        const worldX = e.global.x - worldLayer.x;
        const worldY = e.global.y - worldLayer.y;

        if (buildUidRef.current) {
          callbacksRef.current.onBuildAt(worldX, worldY);
          return;
        }

        // Check if clicked a mob
        for (const m of snap.mobs) {
          if (m.dead) continue;
          if (Math.hypot(m.x - worldX, m.y - worldY) < 44) {
            callbacksRef.current.onInteract('mob', m.id);
            return;
          }
        }
        // Check if clicked a resource
        for (const r of snap.resources) {
          if (r.depleted) continue;
          if (Math.hypot(r.x - worldX, r.y - worldY) < 46) {
            callbacksRef.current.onInteract('resource', r.id);
            return;
          }
        }
        callbacksRef.current.onMove(worldX, worldY);
      });

      const drawGround = (snap: WorldSnapshot) => {
        groundContainer.removeChildren();
        const { width, height, biome } = snap.island;
        const groundTex = getGroundTexture(biome);

        if (groundTex) {
          const tiling = new PIXI.TilingSprite({ texture: groundTex, width, height });
          tiling.tileScale.set(0.65, 0.65);
          if (biome === 'home') {
            tiling.tint = 0xf6ebd2;
          }
          groundContainer.addChild(tiling);
        } else {
          const bg = new PIXI.Graphics();
          const bgColor = biome === 'wildwood' ? 0x253022 : biome === 'home' ? 0x4b5432 : 0x3f4e2c;
          bg.rect(0, 0, width, height).fill(bgColor);
          groundContainer.addChild(bg);
        }

        const border = new PIXI.Graphics();
        border.rect(10, 10, width - 20, height - 20).stroke({ color: 0x16110e, width: 12 });
        groundContainer.addChild(border);
      };

      const applyCutoutAnimation = (
        c: PIXI.Container,
        anim: EntityAnimState,
        isMoving: boolean,
        stepX: number,
        stepY: number,
        dtSec: number,
        t: number,
        hopHeight: number,
        strideLength: number
      ) => {
        const visual = c.getChildByName('visual') as RiggedCutout | null;
        if (!visual) return;
        const baseScale: number = (visual as any).baseScale || 1;

        // Turn: head swings round at a steady rate, feet chase it
        const targetTurn = anim.facing >= 0 ? 0 : 1;
        const turnStep = dtSec / TURN_SECONDS;
        anim.headTurn += Math.max(-turnStep, Math.min(turnStep, targetTurn - anim.headTurn));
        anim.feetTurn += (anim.headTurn - anim.feetTurn) * (1 - Math.exp(-20 * dtSec));

        // Ease between idle and walking so starts and stops don't pop
        const ease = 1 - Math.exp(-12 * dtSec);
        const travelled = Math.hypot(stepX, stepY);
        anim.move += ((isMoving ? 1 : 0) - anim.move) * ease;
        const depthTarget = isMoving && travelled > 0 ? Math.abs(stepY) / travelled : 0;
        anim.depth += (depthTarget * depthTarget - anim.depth) * ease;
        // Steps follow the distance covered, so feet don't slide
        anim.walkPhase += travelled / strideLength;

        const hop = Math.abs(Math.cos(anim.walkPhase)) * anim.move;
        const breath = Math.sin(t * 2.4 + c.x * 0.05) * (1 - anim.move);
        const facingNow = Math.cos(anim.headTurn * Math.PI);

        let offsetX = 0;
        let offsetY = 4 - hop * hopHeight;
        let rot = anim.move * (facingNow * 0.05 * (1 - anim.depth) + Math.sin(anim.walkPhase) * 0.03);
        let sx = 1 - breath * 0.018 - hop * 0.02;
        let sy = 1 + breath * 0.028 + hop * 0.03;

        // Attack / Gather lunge animation
        if (anim.lungeTimer > 0) {
          anim.lungeTimer = Math.max(0, anim.lungeTimer - dtSec * 4.5);
          // Quick strike forward then snap back
          const curve = Math.sin(anim.lungeTimer * Math.PI);
          offsetX += anim.lungeDirX * curve * 22;
          offsetY += anim.lungeDirY * curve * 16 - curve * 6;
          rot += anim.facing * curve * 0.28;
          sx *= 1 + curve * 0.12;
          sy *= 1 - curve * 0.08;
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
        visual.scale.set(baseScale * sx, baseScale * sy);
        visual.pose({
          headTurn: anim.headTurn,
          feetTurn: anim.feetTurn,
          walkPhase: anim.walkPhase,
          move: anim.move,
          depth: anim.depth,
          time: t,
        });
      };

      app.ticker.add((ticker) => {
        const snap = snapshotRef.current;
        if (!snap) return;

        const dtSec = Math.min(0.05, ticker.deltaMS / 1000);
        const now = performance.now();
        const t = now * 0.001;
        const posLerp = 1 - Math.exp(-15 * dtSec);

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
        while (actionQueueRef.current.length > 0) {
          const act = actionQueueRef.current.shift()!;
          // Trigger actor lunge
          for (const [key, c] of entityContainers.entries()) {
            const isActor =
              (act.actorType === 'player' && key.startsWith(`player_${act.actorId}_`)) ||
              (act.actorType === 'mob' && key === `mob_${act.actorId}`);
            if (isActor) {
              const anim = getAnim(key);
              const dx = act.targetX - c.x;
              const dy = act.targetY - c.y;
              const dist = Math.max(1, Math.hypot(dx, dy));
              anim.lungeTimer = 1;
              anim.lungeDirX = dx / dist;
              anim.lungeDirY = dy / dist;
              if (Math.abs(dx) > 2) anim.facing = dx >= 0 ? 1 : -1;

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
          if (keysDown.has('w') || keysDown.has('arrowup')) dy -= 1;
          if (keysDown.has('s') || keysDown.has('arrowdown')) dy += 1;
          if (keysDown.has('a') || keysDown.has('arrowleft')) dx -= 1;
          if (keysDown.has('d') || keysDown.has('arrowright')) dx += 1;
          if (dx !== 0 || dy !== 0) {
            lastWasdSend = now;
            const len = Math.hypot(dx, dy);
            callbacksRef.current.onMove(me.x + (dx / len) * 140, me.y + (dy / len) * 140);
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
            c.addChild(nameTxt, hpBg);
            entitiesLayer.addChild(c);
            entityContainers.set(key, c);
            c.x = m.x;
            c.y = m.y;
            anim.initialized = true;
          }

          const dx = m.x - c.x;
          const dy = m.y - c.y;
          const moveDist = Math.hypot(dx, dy);
          const isMoving = moveDist > 1.2;
          if (Math.abs(dx) > 1.5) {
            anim.facing = dx >= 0 ? 1 : -1;
          }

          c.x += dx * posLerp;
          c.y += dy * posLerp;
          c.zIndex = c.y;

          applyCutoutAnimation(c, anim, isMoving, dx * posLerp, dy * posLerp, dtSec, t, 3, 9);

          const hpBar = c.getChildByName('hpBar') as PIXI.Graphics;
          if (hpBar) {
            hpBar.clear();
            const pct = Math.max(0, m.hp / m.maxHp);
            const barY = m.defId === 'wildwood_raptor' || m.defId === 'shadow_stalker' ? -95 : -71;
            hpBar.rect(-20, barY, 40, 5).fill(0x1f1a17);
            hpBar.rect(-19, barY + 1, 38 * pct, 3).fill(0xef4444);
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
            c.x = p.x;
            c.y = p.y;
            anim.initialized = true;
          }

          const dx = p.x - c.x;
          const dy = p.y - c.y;
          const moveDist = Math.hypot(dx, dy);
          const isMoving = moveDist > 1.5;
          if (Math.abs(dx) > 1.5) {
            anim.facing = dx >= 0 ? 1 : -1;
          }

          c.x += dx * posLerp;
          c.y += dy * posLerp;
          c.zIndex = c.y;

          applyCutoutAnimation(c, anim, isMoving, dx * posLerp, dy * posLerp, dtSec, t, 5, 16);

          const ring = c.getChildByName('autoRing') as PIXI.Graphics;
          if (ring) {
            ring.clear();
            if (p.autoFarming) {
              ring.ellipse(0, 4, 28 + Math.sin(t * 6) * 3, 13).stroke({ color: 0xf59e0b, width: 2.5, alpha: 0.85 });
            }
          }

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
          if (!camInitialized) {
            camX = selfContainer.x;
            camY = selfContainer.y;
            camInitialized = true;
          } else {
            const camLerp = 1 - Math.exp(-9 * dtSec);
            camX += (selfContainer.x - camX) * camLerp;
            camY += (selfContainer.y - camY) * camLerp;
          }
        }
        worldLayer.x = Math.round(app.screen.width / 2 - camX);
        worldLayer.y = Math.round(app.screen.height / 2 - camY);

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
          sl.life -= dtSec * 6.5;
          sl.g.alpha = Math.max(0, sl.life);
          sl.g.scale.set(1 + (1 - sl.life) * 0.35);
          if (sl.life <= 0) {
            fxLayer.removeChild(sl.g);
            sl.g.destroy();
            slashEffects.splice(i, 1);
          }
        }

        // Spawn floating combat/loot text
        while (floatingQueueRef.current.length > 0) {
          const ev = floatingQueueRef.current.shift()!;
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
        } else if (snap.dayPhase === 'night') {
          nightOverlay.rect(0, 0, app.screen.width, app.screen.height).fill({ color: 0x090b16, alpha: 0.56 });
          const lightSources: { x: number; y: number; r: number }[] = [];
          if (selfContainer) {
            lightSources.push({ x: selfContainer.x + worldLayer.x, y: selfContainer.y + worldLayer.y - 20, r: 130 });
          }
          for (const s of snap.structures) {
            if (s.type === 'campfire' || s.type === 'torch_post') {
              lightSources.push({ x: s.x + worldLayer.x, y: s.y + worldLayer.y - 16, r: 170 });
            }
          }
          for (const ls of lightSources) {
            nightOverlay.circle(ls.x, ls.y, ls.r).fill({ color: 0xffa64d, alpha: 0.14 });
            nightOverlay.circle(ls.x, ls.y, ls.r * 0.55).fill({ color: 0xffd27d, alpha: 0.16 });
          }
        }
      });
    })();

    return () => {
      destroyed = true;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      try {
        app.destroy(true);
      } catch {
        // ignore if init not finished
      }
    };
  }, [selfCharId]);

  return (
    <div className="relative w-full h-full overflow-hidden">
      <div ref={hostRef} className="w-full h-full cursor-crosshair" />
      {buildItemUid && (
        <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg bg-amber-900/90 border border-amber-400 text-amber-100 text-sm font-semibold shadow-lg">
          โหมดก่อสร้าง: คลิกบนพื้นที่เกาะบ้านเพื่อวางสิ่งปลูกสร้าง
        </div>
      )}
    </div>
  );
};
