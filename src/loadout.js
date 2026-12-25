// Palm Heat cars and weapons. Shared by the simulation, the menu and the drawing code.
// speed: tiles per second. grip: how fast the car follows the steering, lower slides more.
export const CARS = {
  blitz: { name: 'Kessler Blitz', about: 'Sports sedan. Slowest, but sticks to the road.', speed: 5.4, grip: 10 },
  falkner: { name: 'Falkner Coupe', about: 'Sharp all-rounder.', speed: 5.7, grip: 7 },
  sunspear: { name: 'Sunspear', about: 'Low sports car. Fast, a little loose.', speed: 6, grip: 5.5 },
  brawler: { name: 'Brawler 700', about: 'Muscle car. Fastest, and slides everywhere.', speed: 6.4, grip: 3.5 },
};

// max: live bullets per player. reload: seconds between trigger pulls.
// burst: bullets per pull, gap seconds apart, each up to spread radians off target.
export const WEAPONS = {
  pistol: { name: 'Pistol', about: 'Bullets bounce twice.', speed: 8, bounces: 2, max: 5, reload: 0.18, burst: 1, gap: 0, spread: 0 },
  smg: { name: 'SMG', about: 'Bursts of three, less accurate.', speed: 8.5, bounces: 1, max: 6, reload: 0.45, burst: 3, gap: 0.06, spread: 0.1 },
  rifle: { name: 'Rifle', about: 'Very fast bullets, few at a time.', speed: 12, bounces: 1, max: 3, reload: 0.35, burst: 1, gap: 0, spread: 0 },
};

export const DEFAULT_PICK = { car: 'falkner', weapon: 'pistol' };

// Picks arrive from the network and from localStorage, so unknown values fall back to the default.
export const cleanPick = (pick) => ({
  car: Object.hasOwn(CARS, pick?.car) ? pick.car : DEFAULT_PICK.car,
  weapon: Object.hasOwn(WEAPONS, pick?.weapon) ? pick.weapon : DEFAULT_PICK.weapon,
});
