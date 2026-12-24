/**
 * GameTypes.js
 * Core enums, constants, and helper tables for "Cinder Cone Island" WebXR.
 */

export const ArrowType = Object.freeze({
  STANDARD: "StandardBomb",
  JUMBO: "Jumbo",
  TRIPLE: "Triple",
  LASER: "Laser",
  MINE: "Mine",
});

export const ArrowStrength = Object.freeze({
  WEAK: "Weak",
  NORMAL: "Normal",
  STRONG: "Strong",
  SUPER: "Super",
});

export const BoatSpeed = Object.freeze({
  SLOW: "Slow",
  MEDIUM: "Medium",
  FAST: "Fast",
  FASTEST: "Fastest",
});

export const ToolMode = Object.freeze({
  BOW: "Bow",
  SWORD_SHIELD: "SwordShield",
  SPYGLASS: "Spyglass",
});

export const GameMode = Object.freeze({
  SINGLE_PLAYER: "SinglePlayer",
  COOP: "Coop",
  PVP_1V1: "PvP1v1",
});

export const GamePhase = Object.freeze({
  MENU: "Menu",
  PLAYING: "Playing",
  SLOT_REWARD: "SlotReward",
  GAME_OVER: "GameOver",
  VICTORY: "Victory",
});

/**
 * Multiplier applied to arrow damage and splash radius based on draw strength.
 */
export const STRENGTH_MULT = Object.freeze({
  [ArrowStrength.WEAK]: 0.7,
  [ArrowStrength.NORMAL]: 1.0,
  [ArrowStrength.STRONG]: 1.5,
  [ArrowStrength.SUPER]: 2.2,
});

/**
 * Skeletal pirate boat speeds in meters per second (MPS).
 */
export const BOAT_SPEED_MPS = Object.freeze({
  [BoatSpeed.SLOW]: 2.5,
  [BoatSpeed.MEDIUM]: 4.2,
  [BoatSpeed.FAST]: 6.5,
  [BoatSpeed.FASTEST]: 9.0,
});

/**
 * Complete stats table for all bow arrow ordnance and deployables.
 */
export const ARROW_STATS = Object.freeze({
  [ArrowType.STANDARD]: Object.freeze({
    id: ArrowType.STANDARD,
    name: "Standard Bomb Arrow",
    damage: 100,
    splashRadius: 4.5,
    speed: 55.0,
    gravity: 9.81,
    impulseStrength: 1.0,
    color: 0xff6622,
    cooldown: 0.2,
    description: "Standard black-powder explosive arrow with reliable ballistic arc and ocean splash.",
  }),
  [ArrowType.JUMBO]: Object.freeze({
    id: ArrowType.JUMBO,
    name: "Jumbo Bomb Arrow",
    damage: 260,
    splashRadius: 9.0,
    speed: 40.0,
    gravity: 12.0,
    impulseStrength: 2.4,
    color: 0xff2200,
    cooldown: 0.65,
    description: "Heavy volcanic ordnance triggering massive hull-cratering explosions and shockwaves.",
  }),
  [ArrowType.TRIPLE]: Object.freeze({
    id: ArrowType.TRIPLE,
    name: "Triple Bomb Arrow",
    damage: 85,
    projectiles: 3,
    spreadAngle: 0.12, // radians fan spread
    splashRadius: 3.8,
    speed: 52.0,
    gravity: 9.81,
    impulseStrength: 0.8,
    color: 0xffaa00,
    cooldown: 0.4,
    description: "Splits into 3 fan-spread explosive arrows ideal for shredding boat flotillas.",
  }),
  [ArrowType.LASER]: Object.freeze({
    id: ArrowType.LASER,
    name: "Laser Rail Arrow",
    damage: 180,
    splashRadius: 2.2,
    speed: 160.0,
    gravity: 1.2,
    impulseStrength: 0.6,
    color: 0x00ffff,
    cooldown: 0.3,
    description: "Hyper-velocity straight beam puncturing distant enemy hulls with pinpoint precision.",
  }),
  [ArrowType.MINE]: Object.freeze({
    id: ArrowType.MINE,
    name: "Naval Mine",
    damage: 240,
    splashRadius: 7.0,
    speed: 28.0,
    gravity: 14.0,
    floatDuration: 25.0, // seconds active bobbing in ocean
    triggerRadius: 3.5,
    impulseStrength: 2.0,
    color: 0x33ff55,
    cooldown: 0.8,
    description: "Floats on water swells and violently detonates when enemy hulls make contact.",
  }),
});

/**
 * Geometric configuration for the volcanic cinder cone islands.
 */
export const ISLAND_CONFIG = Object.freeze({
  summitHeight: 26,
  summitRadius: 4.2,
  coopSummitRadius: 6.8,
  beachRadius: 48,
  skirtRadius: 58,
  pvpIslandSpacing: 175,
});
