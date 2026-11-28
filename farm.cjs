const windowMs = 30 * 60_000;
const minimumMs = 2 * 60_000;

function integer(value, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= 0 && value <= max ? value : null;
}

function label(value) {
  return typeof value === 'string' ? value.trim().slice(0, 100) : '';
}

function cleanSnapshot(value) {
  if (!value || !Array.isArray(value.items)) return null;
  const items = new Map();
  for (const item of value.items.slice(0, 32)) {
    const name = label(item?.name);
    const count = integer(item?.count);
    if (!name || count === null || !['potion', 'ball'].includes(item.kind)) continue;
    const id = JSON.stringify([item.kind, name]);
    items.set(id, { id, name, count, kind: item.kind, selected: item.selected === true });
  }
  const maxHp = integer(value.maxHp);
  const hp = integer(value.hp, maxHp ?? 0);
  return {
    gold: integer(value.gold), hp, maxHp, threshold: integer(value.threshold, 100),
    hunt: label(value.hunt), pokemon: label(value.pokemon), items: [...items.values()],
  };
}

function cleanRule(value) {
  return {
    enabled: value?.enabled === true,
    armed: value?.armed !== false,
    uncertain: value?.uncertain === true,
    waitForGold: integer(value?.waitForGold),
    blocked: ['price', 'unavailable'].includes(value?.blocked) ? value.blocked : '',
    minimum: integer(value?.minimum, 1_000_000) ?? 500,
    lot: Math.max(1, integer(value?.lot, 1_000_000) ?? 500),
    price: integer(value?.price, 1_000_000_000),
    observedPrice: integer(value?.observedPrice, 1_000_000_000),
    healing: integer(value?.healing, 1_000_000),
    healingPct: Number.isFinite(value?.healingPct) && value.healingPct > 0 && value.healingPct <= 100 ? value.healingPct : null,
    reserve: integer(value?.reserve, 1_000_000_000) ?? 0,
    capturePct: Number.isFinite(value?.capturePct) && value.capturePct > 0 && value.capturePct <= 100
      ? value.capturePct : null,
    captureHunt: label(value?.captureHunt),
  };
}

function recordFarm(history, snapshot, now) {
  const previous = history.at(-1);
  const signature = (entry) => JSON.stringify([
    entry.hunt, entry.pokemon, entry.maxHp, entry.threshold,
    entry.items.filter(({ selected }) => selected).map(({ id }) => id).sort(),
  ]);
  if (previous && (now - previous.at > 45_000 || signature(previous) !== signature(snapshot))) history.length = 0;
  history.push({ ...snapshot, at: now });
  while (history.length > 1 && now - history[0].at > windowMs) history.shift();
}

function summarizeFarm(history, rules) {
  const latest = history.at(-1);
  if (!latest) return null;
  const durationMs = latest.at - history[0].at;
  const factor = durationMs >= minimumMs ? 3_600_000 / durationMs : null;
  const consumed = new Map();
  let positiveGold = 0;
  let goldReadable = true;
  for (let index = 1; index < history.length; index++) {
    const before = history[index - 1];
    const after = history[index];
    if (before.gold === null || after.gold === null) goldReadable = false;
    else {
      positiveGold += Math.max(0, after.gold - before.gold);
    }
    const quantities = new Map(before.items.map(({ id, count }) => [id, count]));
    for (const { id, count } of after.items) {
      if (quantities.has(id)) consumed.set(id, (consumed.get(id) ?? 0) + Math.max(0, quantities.get(id) - count));
    }
  }
  let priced = true;
  let totalCost = 0;
  for (const [id, amount] of consumed) {
    const price = rules[id]?.observedPrice ?? rules[id]?.price;
    if (amount && price == null) priced = false;
    else totalCost += amount * (price ?? 0);
  }
  const goldPerHour = factor && goldReadable ? Math.round(positiveGold * factor) : null;
  const costPerHour = factor && priced ? Math.round(totalCost * factor) : null;
  const deficit = latest.maxHp && latest.threshold !== null
    ? Math.ceil(latest.maxHp * (100 - latest.threshold) / 100) : 0;
  const items = latest.items.map((item) => {
    const rule = cleanRule(rules[item.id]);
    const price = rule.observedPrice ?? rule.price;
    const healing = rule.healing || (latest.maxHp && rule.healingPct ? latest.maxHp * rule.healingPct / 100 : 0);
    const usefulHealing = item.kind === 'potion' && healing ? Math.min(deficit, healing) : 0;
    return {
      ...item, rule,
      consumedPerHour: factor ? Math.round((consumed.get(item.id) ?? 0) * factor) : null,
      goldPerUsefulHp: usefulHealing && price !== null ? price / usefulHealing : null,
      goldPerCapture: item.kind === 'ball' && rule.capturePct && price !== null &&
        rule.captureHunt === latest.hunt ? price * 100 / rule.capturePct : null,
      capturesPerHour: factor && item.kind === 'ball' && rule.capturePct && rule.captureHunt === latest.hunt
        ? (consumed.get(item.id) ?? 0) * factor * rule.capturePct / 100 : null,
    };
  });
  return {
    ...latest, items, durationMs, goldPerHour, costPerHour,
    netPerHour: goldPerHour !== null && costPerHour !== null ? goldPerHour - costPerHour : null,
  };
}

module.exports = { cleanSnapshot, cleanRule, recordFarm, summarizeFarm };
