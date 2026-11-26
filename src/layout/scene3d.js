// Several molecules in 3D at once (Turn in 3D with more than one selected, a 3D model of them): each built on its own,
// then put together as one scene. Molecules held by hydrogen bonds (an acid's dimer, a base pair, water) are docked:
// moved as rigid bodies until each hydrogen bond is as long as one is and points the way its donor's hydrogen and
// its acceptor's lone pair would, with no atoms of two molecules on each other; the rest stand where they are drawn.
import { bondsByAtom, otherEnd } from '../model/doc.js';
import { bestRotation, rotationAbout } from './threeD.js';
import { minimisedIn3D } from '../io/threeD.js';

const HBOND = { hydrogen: 1.9 / 1.54, heavy: 2.85 / 1.54 }; // H···A and D···A, in bond lengths (C–C, 1.54 Å)
const ROOM = { heavy: 3.1 / 1.54, hydrogen: 2.3 / 1.54 }; // nearer than this, two molecules' atoms (any, or one an H) clash

// The molecules (covalently bonded: hydrogen bonds and links left out) among these atoms, each its atom ids
export function covalentPieces(doc, atomIds) {
  const wanted = new Set(atomIds);
  const byAtom = bondsByAtom(doc, { links: false });
  const seen = new Set();
  const pieces = [];
  for (const start of atomIds) {
    if (seen.has(start)) continue;
    const piece = [start];
    seen.add(start);
    for (let k = 0; k < piece.length; k++) {
      for (const bond of byAtom.get(piece[k]) ?? []) {
        if (bond.kind === 'hbond' || bond.kind === 'link') continue;
        const other = otherEnd(bond, piece[k]);
        if (wanted.has(other) && !seen.has(other)) {
          seen.add(other);
          piece.push(other);
        }
      }
    }
    pieces.push(piece);
  }
  return pieces;
}

// The hydrogen bonds between atoms of these molecules (`order`: each molecule's atom ids in its model's order):
// [{ p, i, q, j }]: molecule p's atom i to molecule q's atom j (p ≠ q; within one molecule its own model makes it)
export function hydrogenBondsBetween(doc, order) {
  const where = new Map();
  order.forEach((ids, p) => ids.forEach((id, i) => where.set(id, [p, i])));
  const out = [];
  for (const bond of doc.bonds.values()) {
    if (bond.kind !== 'hbond' || !where.has(bond.a) || !where.has(bond.b)) continue;
    const [[p, i], [q, j]] = [where.get(bond.a), where.get(bond.b)];
    if (p !== q) out.push({ p, i, q, j });
  }
  return out;
}

const sub = (u, v) => u.map((x, k) => x - v[k]);
const add = (u, v) => u.map((x, k) => x + v[k]);
const times = (u, s) => u.map((x) => x * s);
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const norm = (u) => Math.hypot(...u);
const turn = (r, v) => r.map((row) => dot(row, v));
const centroid = (points) => times(points.reduce(add, [0, 0, 0]), 1 / points.length);
const multiply = (a, b) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]));
const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

// Puts the molecules together. `pieces`: [{ elements, points (the model's every atom, in bond lengths: the molecule's
// own atoms first, then the hydrogens and groups it adds), bonds ([a, b, order, kind]), own (how many are the
// molecule's), page ([[x, y]]: the own atoms where they are drawn, y down) }]; `hbonds`: hydrogenBondsBetween's.
// Returns each piece's points placed in one frame (x right, y up, z towards the viewer), the scene's middle at 0.
export function arrange(pieces, hbonds) {
  // each as it is drawn: turned so that it lies as on the page (its atoms' places seen from the front), where it is
  const placed = pieces.map((piece) => {
    const own = piece.points.slice(0, piece.own);
    const flat = piece.page.map(([x, y]) => [x, -y, 0]);
    const [c, f] = [centroid(own), centroid(flat)];
    const r = own.length >= 3 ? bestRotation(own.map((p) => sub(p, c)), flat.map((p) => sub(p, f))) : IDENTITY;
    return piece.points.map((p) => add(turn(r, sub(p, c)), f));
  });
  // the molecules held by hydrogen bonds: docked, one at a time, onto those already in place (the first of each set
  // stays where it is drawn)
  const docked = new Set();
  const before = new Set(); // (the sets refined already)
  for (let start = 0; start < pieces.length; start++) {
    if (docked.has(start) || !hbonds.some((h) => h.p === start || h.q === start)) continue;
    docked.add(start);
    const queue = [start];
    while (queue.length) {
      const here = queue.shift();
      for (const h of hbonds) {
        const next = h.p === here ? h.q : h.q === here ? h.p : null;
        if (next === null || docked.has(next)) continue;
        placed[next] = dock(pieces, placed, next, [...docked], hbonds);
        docked.add(next);
        queue.push(next);
      }
    }
    // (a ring of them, three waters, or a pair held by two or three bonds: all moved together until every bond fits)
    refine(pieces, placed, [...docked].filter((k) => !before.has(k)), hbonds);
    for (const k of docked) before.add(k);
  }
  const all = placed.flat();
  const middle = centroid(all);
  return placed.map((points) => points.map((p) => sub(p, middle)));
}

// How well atom i of a molecule fits as a hydrogen bond's donor, the bond leaving it towards `unit` (0 best;
// Infinity: no hydrogen to give). D–H···A as straight as can be: a hydrogen drawn as the bond's end (its bond to its
// donor pointing on at the acceptor); an O–H free to turn about its one bond: at the tetrahedral angle from that
// bond, any way round (its hydrogen turned into line afterwards: towardAcceptors); any other N–H, O–H: one of its
// hydrogens pointing at the acceptor, as the model has them (a ring NH, an amide's or aromatic NH2: flat).
function donorOff(piece, points, i, unit) {
  const near = piece.bonds.filter(([a, b, , kind]) => kind !== 'hbond' && (a === i || b === i)).map(([a, b, order]) => [a === i ? b : a, order ?? 1]);
  const direction = (from, to) => {
    const v = sub(points[to], points[from]);
    return times(v, 1 / (norm(v) || 1));
  };
  if (piece.elements[i] === 'H') return near.length ? 8 * (1 - dot(direction(near[0][0], i), unit)) : 0;
  const heavy = near.filter(([j]) => piece.elements[j] !== 'H');
  const hydrogens = near.filter(([j]) => piece.elements[j] === 'H').map(([j]) => j);
  if (!hydrogens.length) return Infinity;
  if (piece.elements[i] === 'O' && heavy.length === 1 && heavy[0][1] === 1) return 6 * (dot(direction(heavy[0][0], i), unit) - 1 / 3) ** 2;
  return 8 * (1 - Math.max(...hydrogens.map((j) => dot(direction(i, j), unit))));
}

// How well atom i fits as an acceptor, the bond leaving it towards `unit` (towards the donor's hydrogen): its lone
// pairs' side, away from its neighbours (an O–H's: the same cone as a donor's); a hydrogen accepts nothing.
function acceptorOff(piece, points, i, unit) {
  if (piece.elements[i] === 'H') return Infinity;
  const near = piece.bonds.filter(([a, b, , kind]) => kind !== 'hbond' && (a === i || b === i)).map(([a, b, order]) => [a === i ? b : a, order ?? 1]);
  const heavy = near.filter(([j]) => piece.elements[j] !== 'H');
  // an sp3 O or N with hydrogens (water, an alcohol, an amine): at its lone pairs, about the tetrahedral angle from
  // each of its bonds (a water accepts away from its own hydrogens: in a ring of three the bonds bend, as they do)
  if (['O', 'N'].includes(piece.elements[i]) && near.length && near.length < 4 && near.every(([, order]) => order === 1) && near.length > heavy.length) {
    return near.reduce((sum, [j]) => {
      const v = sub(points[j], points[i]);
      return sum + 2 * (dot(times(v, 1 / (norm(v) || 1)), unit) + 1 / 3) ** 2;
    }, 0);
  }
  // a C=O (C=S): towards one of its lone pairs, at about 120° from the double bond and in the plane of the carbon's
  // bonds (C=O···H bent, not along the bond)
  if (['O', 'S'].includes(piece.elements[i]) && heavy.length === 1 && heavy[0][1] === 2) {
    const c = heavy[0][0];
    const axis = sub(points[i], points[c]);
    const u = times(axis, 1 / (norm(axis) || 1));
    let off = 3 * (dot(u, unit) - 0.5) ** 2;
    const others = piece.bonds.filter(([a, b, , kind]) => kind !== 'hbond' && (a === c || b === c)).map(([a, b]) => (a === c ? b : a)).filter((j) => j !== i);
    if (others.length >= 2) {
      const [p, q] = [sub(points[others[0]], points[c]), sub(points[others[1]], points[c])];
      const n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
      off += 2 * (dot(times(n, 1 / (norm(n) || 1)), unit)) ** 2;
    }
    return off;
  }
  const side = freeSide(piece, points, i);
  return side ? 1.5 * (1 - dot(side, unit)) : 0;
}

// Where the free side of an atom points (its hydrogen's or lone pair's way): away from its covalent neighbours
function freeSide(piece, points, i) {
  const near = piece.bonds.filter(([a, b, , kind]) => kind !== 'hbond' && (a === i || b === i)).map(([a, b]) => (a === i ? b : a)).filter((j) => piece.elements[j] !== 'H');
  if (!near.length) return null;
  const away = near.reduce((sum, j) => {
    const v = sub(points[i], points[j]);
    return add(sum, times(v, 1 / (norm(v) || 1)));
  }, [0, 0, 0]);
  const length = norm(away);
  return length < 1e-6 ? null : times(away, 1 / length);
}

// Molecule `k` moved as a rigid body onto the molecules `fixed` (already placed): its hydrogen bonds to them as long
// as one is and pointing along both ends' free sides, no atom of it on theirs. Tried from many starts (each with its
// hydrogen-bonded atom where the bond would put it, turned another way), each improved by small steps.
function dock(pieces, placed, k, fixed, hbonds) {
  const piece = pieces[k];
  const mine = hbonds.filter((h) => (h.p === k && fixed.includes(h.q)) || (h.q === k && fixed.includes(h.p)))
    .map((h) => (h.p === k ? { i: h.i, q: h.q, j: h.j } : { i: h.j, q: h.p, j: h.i }));
  const own = placed[k];
  const centre = centroid(own);
  const local = own.map((p) => sub(p, centre));
  const others = fixed.flatMap((q) => placed[q].map((p, j) => ({ p, h: pieces[q].elements[j] === 'H', q, j })));
  // (the atoms of a hydrogen bond, and the hydrogens on them, may come near: not a clash)
  const bonded = (piece0, points0, i) => new Set([i, ...piece0.bonds.filter(([a, b, , kind]) => kind !== 'hbond' && (a === i || b === i)).map(([a, b]) => (a === i ? b : a)).filter((j) => piece0.elements[j] === 'H')]);
  const exemptMine = new Set(mine.flatMap(({ i }) => [...bonded(piece, own, i)]));
  const exemptTheirs = new Set(mine.flatMap(({ q, j }) => [...bonded(pieces[q], placed[q], j)].map((x) => `${q}:${x}`)));
  const at = (r, t) => local.map((p) => add(turn(r, p), t));
  const energy = (points) => {
    let e = 0;
    for (const { i, q, j } of mine) {
      const [a, b] = [points[i], placed[q][j]];
      const hydrogen = piece.elements[i] === 'H' || pieces[q].elements[j] === 'H';
      const d = norm(sub(a, b));
      const target = hydrogen ? HBOND.hydrogen : HBOND.heavy;
      e += 10 * (d - target) ** 2;
      // (along both free sides: a donor's hydrogen, an acceptor's lone pair, facing the other end)
      const along = sub(b, a);
      const unit = times(along, 1 / (d || 1));
      // (whichever end gives its hydrogen: the better way round)
      const back = times(unit, -1);
      const roles = Math.min(donorOff(piece, points, i, unit) + acceptorOff(pieces[q], placed[q], j, back), donorOff(pieces[q], placed[q], j, back) + acceptorOff(piece, points, i, unit));
      e += Number.isFinite(roles) ? roles : 4;
    }
    for (let m = 0; m < points.length; m++) {
      if (exemptMine.has(m)) continue;
      const h = piece.elements[m] === 'H';
      for (const o of others) {
        if (exemptTheirs.has(`${o.q}:${o.j}`)) continue;
        const room = h || o.h ? ROOM.hydrogen : ROOM.heavy;
        const d = norm(sub(points[m], o.p));
        if (d < room) e += 5 * (room - d) ** 2;
      }
    }
    return e;
  };
  // starts: turned 24 ways, moved so that the first bond's atom lies where its partner's free side says
  const [first] = mine;
  const partner = placed[first.q][first.j];
  // (out along the partner's hydrogen if it has one, else its free side)
  const partnerH = pieces[first.q].bonds.filter(([a, b, , kind]) => kind !== 'hbond' && (a === first.j || b === first.j)).map(([a, b]) => (a === first.j ? b : a)).find((j) => pieces[first.q].elements[j] === 'H');
  const side = partnerH !== undefined ? normalized(sub(placed[first.q][partnerH], partner)) : freeSide(pieces[first.q], placed[first.q], first.j) ?? [1, 0, 0];
  const goal = add(partner, times(side, piece.elements[first.i] === 'H' || pieces[first.q].elements[first.j] === 'H' ? HBOND.hydrogen : HBOND.heavy));
  let seed = 1;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  let best = null;
  for (let s = 0; s < 24; s++) {
    let r = s === 0 ? IDENTITY : rotationAbout(normalized([random() - 0.5, random() - 0.5, random() - 0.5]), random() * 2 * Math.PI);
    let t = sub(goal, turn(r, local[first.i]));
    let e = energy(at(r, t));
    // small steps: moves along each axis and turns about each, smaller as nothing helps
    for (let step = 0.4; step > 0.005; step /= 2) {
      for (let better = true, rounds = 0; better && rounds < 40; rounds++) {
        better = false;
        for (let axis = 0; axis < 3; axis++) {
          for (const sign of [1, -1]) {
            const move = [0, 0, 0];
            move[axis] = sign * step;
            const t2 = add(t, move);
            const e2 = energy(at(r, t2));
            if (e2 < e) [t, e, better] = [t2, e2, true];
            const spin = rotationAbout([0, 1, 2].map((q) => (q === axis ? 1 : 0)), sign * step * 0.5);
            // (turned about its own middle, where it is)
            const r2 = multiply(spin, r);
            const e3 = energy(at(r2, t));
            if (e3 < e) [r, e, better] = [r2, e3, true];
          }
        }
      }
    }
    if (!best || e < best.e) best = { e, r, t };
  }
  return at(best.r, best.t);
}

// How far a hydrogen bond between molecules (`h`: { p, i, q, j }) is from one, as their points (`pts`, each
// molecule's) have it: its length, and the better way round of who gives the hydrogen (dock's terms)
function bondOff(pieces, pts, h, role = null) {
  const [a, b] = [pts[h.p][h.i], pts[h.q][h.j]];
  const hydrogen = pieces[h.p].elements[h.i] === 'H' || pieces[h.q].elements[h.j] === 'H';
  const d = norm(sub(b, a));
  const unit = times(sub(b, a), 1 / (d || 1));
  const back = times(unit, -1);
  // (`role`: which end gives the hydrogen, 'p' or 'q'; null: the better)
  const pGives = donorOff(pieces[h.p], pts[h.p], h.i, unit) + acceptorOff(pieces[h.q], pts[h.q], h.j, back);
  const qGives = donorOff(pieces[h.q], pts[h.q], h.j, back) + acceptorOff(pieces[h.p], pts[h.p], h.i, unit);
  const roles = role === 'p' ? pGives : role === 'q' ? qGives : Math.min(pGives, qGives);
  return 10 * (d - (hydrogen ? HBOND.hydrogen : HBOND.heavy)) ** 2 + (Number.isFinite(roles) ? roles : 4);
}

// A set of molecules docked one at a time (`set`, the first staying where it is) moved together, by small steps of
// each, until all their hydrogen bonds fit as well as they can at once: docked one by one, the last of a ring (the
// third of three waters) could only make its two bonds bent; a pair held by several bonds, each of them a compromise.
function refine(pieces, placed, set, hbonds) {
  const inSet = new Set(set);
  const bonds = hbonds.filter((h) => inSet.has(h.p) && inSet.has(h.q));
  if (set.length < 2 || bonds.length < set.length) return;
  // who gives each bond's hydrogen, where either end could (water to water; not O–H···O=C): every way tried, the one
  // that fits best, each atom giving and taking once where it can (three waters in a ring: each gives one, takes one)
  const canGive = (p, i) => pieces[p].elements[i] === 'H' || pieces[p].bonds.some(([a, b, , kind]) => kind !== 'hbond' && (a === i || b === i) && pieces[p].elements[a === i ? b : a] === 'H');
  const open = bonds.map((h, k) => (canGive(h.p, h.i) && canGive(h.q, h.j) && pieces[h.p].elements[h.i] !== 'H' && pieces[h.q].elements[h.j] !== 'H' ? k : -1)).filter((k) => k >= 0);
  if (!open.length || open.length > 6) {
    settle(pieces, placed, set, bonds, bonds.map(() => null));
    return;
  }
  const start = placed.map((points) => points);
  let best = null;
  for (let mask = 0; mask < 2 ** open.length; mask++) {
    for (const k of set) placed[k] = start[k];
    const roles = bonds.map(() => null);
    open.forEach((k, bit) => { roles[k] = mask & (1 << bit) ? 'q' : 'p'; });
    // (an atom giving or taking more than one: a little worse)
    const count = new Map();
    roles.forEach((role, k) => {
      if (!role) return;
      const h = bonds[k];
      const [giver, taker] = role === 'p' ? [`${h.p}:${h.i}`, `${h.q}:${h.j}`] : [`${h.q}:${h.j}`, `${h.p}:${h.i}`];
      count.set(`give ${giver}`, (count.get(`give ${giver}`) ?? 0) + 1);
      count.set(`take ${taker}`, (count.get(`take ${taker}`) ?? 0) + 1);
    });
    const crowded = [...count.values()].reduce((sum, n) => sum + 0.8 * Math.max(0, n - 1), 0);
    const e = settle(pieces, placed, set, bonds, roles) + crowded;
    if (!best || e < best.e) best = { e, points: set.map((k) => placed[k]) };
  }
  set.forEach((k, x) => { placed[k] = best.points[x]; });
}

// The molecules of `set` moved by small steps (the first staying) until their hydrogen bonds (`bonds`, each given by
// the end its `roles` says: 'p', 'q' or null, the better) fit best, no atoms on each other. Returns how well they fit.
function settle(pieces, placed, set, bonds, roles) {
  // (the atoms of the bonds and their hydrogens may come near each other: not a clash)
  const exempt = new Set();
  for (const h of bonds) {
    for (const [p, i] of [[h.p, h.i], [h.q, h.j]]) {
      exempt.add(`${p}:${i}`);
      for (const [a, b, , kind] of pieces[p].bonds) if (kind !== 'hbond' && (a === i || b === i) && pieces[p].elements[a === i ? b : a] === 'H') exempt.add(`${p}:${a === i ? b : a}`);
    }
  }
  const energy = () => {
    let e = bonds.reduce((sum, h, k) => sum + bondOff(pieces, placed, h, roles[k]), 0);
    for (let x = 0; x < set.length; x++) {
      for (let y = x + 1; y < set.length; y++) {
        const [p, q] = [set[x], set[y]];
        placed[p].forEach((a, i) => {
          if (exempt.has(`${p}:${i}`)) return;
          placed[q].forEach((b, j) => {
            if (exempt.has(`${q}:${j}`)) return;
            const room = pieces[p].elements[i] === 'H' || pieces[q].elements[j] === 'H' ? ROOM.hydrogen : ROOM.heavy;
            const d = norm(sub(a, b));
            if (d < room) e += 5 * (room - d) ** 2;
          });
        });
      }
    }
    return e;
  };
  let e = energy();
  for (let step = 0.2; step > 0.004; step /= 2) {
    for (let better = true, rounds = 0; better && rounds < 60; rounds++) {
      better = false;
      for (const k of set.slice(1)) {
        for (let axis = 0; axis < 3; axis++) {
          for (const sign of [1, -1]) {
            const was = placed[k];
            const move = [0, 0, 0];
            move[axis] = sign * step;
            placed[k] = was.map((p) => add(p, move));
            let e2 = energy();
            if (e2 < e) {
              [e, better] = [e2, true];
              continue;
            }
            const c = centroid(was);
            const spin = rotationAbout([0, 1, 2].map((q) => (q === axis ? 1 : 0)), sign * step * 0.5);
            placed[k] = was.map((p) => add(turn(spin, sub(p, c)), c));
            e2 = energy();
            if (e2 < e) [e, better] = [e2, true];
            else placed[k] = was;
          }
        }
      }
    }
  }
  return e;
}

const normalized = (v) => times(v, 1 / (norm(v) || 1));

// The stick models of several molecules (each { elements, bonds, groups, drawn, base } with `base` placed in the scene)
// as one: the molecules' own atoms first, in order (the scene's `drawn`), then each one's added atoms; and the
// hydrogen bonds between them as sticks of their own (`hbonds`: hydrogenBondsBetween's)
export function sceneSticks(sticks, hbonds) {
  const ownStart = [];
  const addedStart = [];
  let n = 0;
  for (const s of sticks) {
    ownStart.push(n);
    n += s.drawn;
  }
  for (const s of sticks) {
    addedStart.push(n);
    n += s.elements.length - s.drawn;
  }
  const index = (p, i) => (i < sticks[p].drawn ? ownStart[p] + i : addedStart[p] + i - sticks[p].drawn);
  const elements = new Array(n);
  const base = new Array(n);
  const bonds = [];
  const groups = [];
  sticks.forEach((s, p) => {
    s.elements.forEach((el, i) => {
      elements[index(p, i)] = el;
      base[index(p, i)] = s.base[i];
    });
    for (const [a, b, order, kind] of s.bonds) bonds.push([index(p, a), index(p, b), order, kind]);
    for (const g of s.groups ?? []) groups.push({ name: g.name, atoms: g.atoms.map((i) => index(p, i)) });
  });
  for (const { p, i, q, j } of hbonds) bonds.push([index(p, i), index(q, j), 1, 'hbond']);
  return { elements, bonds, groups, drawn: ownStart.length ? sticks.reduce((sum, s) => sum + s.drawn, 0) : 0, base };
}

// A model's points (model3D's: in its own mean bond) in the scene's unit, a C–C bond (1.54 Å): the molecules of a
// scene alike, and a hydrogen bond's length (HBOND) true. Where the model doesn't say (a complex built by UFF): as
// an organic molecule's mean bond, about 1.45 Å.
export function inSceneUnits(model) {
  const f = (model.angstrom ?? 1.45) / 1.54;
  const scaled = (points) => points?.map((p) => p.map((v) => v * f));
  return { ...model, points: scaled(model.points), atoms: model.atoms && { ...model.atoms, points: scaled(model.atoms.points) } };
}

// A scene's stick model (sceneSticks', put together: docked) minimised as one by MMFF94s+ (OpenChemLib's, the
// builder's force field), every atom free: the hydrogen bonds, their lengths and angles, who gives and who takes,
// come from the force field, the docking only its start. `charges`: each atom's (the molecules' own atoms first, as
// the sticks have them; the hydrogens the models added 0). The sticks' points minimised (in the scene's unit), or
// null: a label, a coordination or partial bond, an atom MMFF94 has no type for (then the docking stands).
const ANGSTROM = 1.54; // (the scene's unit, a C–C bond)
export async function relaxed(sticks, charges) {
  const { elements, base, bonds } = sticks;
  if (elements.some((el) => !/^[A-Z][a-z]?$/.test(el)) || bonds.some(([, , , kind]) => kind && kind !== 'hbond')) return null;
  const covalent = bonds.filter(([, , , kind]) => kind !== 'hbond');
  if (elements.length > 999 || covalent.length > 999) return null;
  const f = (v, w, d = 4) => v.toFixed(d).padStart(w);
  const molfile = (points) => {
    const lines = ['', '  olomol            3D', '', `${String(elements.length).padStart(3)}${String(covalent.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`];
    elements.forEach((el, i) => lines.push(`${f(points[i][0], 10)}${f(points[i][1], 10)}${f(points[i][2], 10)} ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`));
    for (const [a, b, order] of covalent) lines.push(`${String(a + 1).padStart(3)}${String(b + 1).padStart(3)}${String([1, 2, 3].includes(order) ? order : 1).padStart(3)}  0`);
    const charged = charges.flatMap((c, i) => (c ? [[i + 1, c]] : []));
    for (let k = 0; k < charged.length; k += 8) lines.push(`M  CHG${String(charged.slice(k, k + 8).length).padStart(3)}${charged.slice(k, k + 8).map(([i, c]) => `${String(i).padStart(4)}${String(c).padStart(4)}`).join('')}`);
    lines.push('M  END');
    return lines.join('\n');
  };
  // from the start as docked and from STARTS more, each atom moved a little off it (always the same moves): a start
  // that is flat by symmetry (three waters docked in a plane) keeps a minimiser there, on a saddle, where the forces
  // out of the plane cancel; the lowest energy of them all is taken
  const start = base.map((p) => p.map((v) => v * ANGSTROM));
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const starts = [start, ...Array.from({ length: STARTS }, () => start.map((p) => p.map((v) => v + JIGGLE * 2 * random())))];
  const made = (await Promise.all(starts.map((points) => minimisedIn3D(molfile(points)).catch(() => null))))
    .filter((m) => m?.points?.length === elements.length && Number.isFinite(m.energy));
  if (!made.length) return null;
  const best = made.reduce((a, b) => (b.energy < a.energy ? b : a));
  return best.points.map((p) => p.map((v) => v / ANGSTROM));
}
const STARTS = 5; // (starts besides the docked one)
const JIGGLE = 0.3; // how far (Å) each atom of such a start is moved, at most, along each axis
