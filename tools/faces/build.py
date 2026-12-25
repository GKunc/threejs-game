"""Bakes everybody's head into src/client/faces.ts.

    git clone --depth 1 https://github.com/makehumancommunity/makehuman
    python3 tools/faces/build.py makehuman/makehuman/data

The heads are mixed from MakeHuman's body and face shapes, which are in the public domain (CC0 1.0). They are all the
same mesh, pulled about, and the same left and right, so what's kept is half of one and how far the others are from it.
"""
import base64
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

from people import PEOPLE
from shapes import Body

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / 'src/client/faces.ts'
# Decimetres to metres, and a little over, because everyone's seen from a long way off.
SCALE = 0.1055
# Where the middle between the eyes goes. The game looks along -z.
EYES = np.array([0.0, 1.676, -0.0725])
UNIT = 1 / 60000

data = Path(sys.argv[1])
body = Body(data)
W = body.weights()
bones = json.loads((data / 'rigs/default.mhskel').read_text())['bones']


def hung(name):
    out = {name}
    while more := {k for k, b in bones.items() if b['parent'] in out} - out:
        out |= more
    return sum(W[k] for k in out if k in W)


quads = np.array(body.faces['body'])
n = quads.max() + 1
neck = sum(W[k] for k in ('neck01', 'neck02', 'neck03'))
head, jaw = hung('head'), hung('jaw')
kept = (head + neck)[:n] > 0.5
quads = quads[kept[quads].all(1)]
eyeball = np.unique(np.array(body.faces['helper-l-eye']))


def ball(v):
    p = v[eyeball]
    s = np.linalg.lstsq(np.c_[2 * p, np.ones(len(p))], (p ** 2).sum(1), rcond=None)[0]
    return s[:3], np.sqrt(s[3] + (s[:3] ** 2).sum())


def placed(v):
    """In the game's own space, with the eyes where the eyes go."""
    c, r = ball(v)
    out = (v[:n] - [0, c[1], c[2]]) * SCALE
    out[:, [0, 2]] *= -1
    return out + EYES, c[0] * SCALE, r * SCALE


everyone = {'african': 1, 'asian': 1, 'caucasian': 1}
usual = 0.5 * body.person(True, 0.05, everyone) + 0.5 * body.person(False, 0.05, everyone)
mean, apart, radius = placed(usual)

# One of each pair, and the ones in the middle. The game's right is where x is positive.
used = np.unique(quads)
right = [i for i in used if body.base[i, 0] < 1e-3]
twin = {}
left = np.array([i for i in used if body.base[i, 0] > -1e-3])
for i in right:
    twin[i] = left[np.argmin(((body.base[left] - body.base[i] * [-1, 1, 1]) ** 2).sum(1))]
middle = {i for i in right if abs(body.base[i, 0]) < 1e-3}
print(len(used), 'in all,', len(right), 'kept,', len(middle), 'in the middle; worst pair', max(np.linalg.norm(body.base[twin[i]] - body.base[i] * [-1, 1, 1]) for i in right).round(4))

near, at = defaultdict(set), defaultdict(list)
for q in quads.tolist():
    for k in range(4):
        near[q[k]].add(q[k - 1])
        near[q[k - 1]].add(q[k])
        at[q[k]].append(set(q))


def loop(a, b):
    """Follows the edge from a to b, straight on at every crossing, until it comes back."""
    out = [a, b]
    while True:
        i, j = out[-2:]
        on = [k for k in near[j] if k != i and not any(k in q for q in at[i])]
        if len(on) != 1:
            raise ValueError(f'the line ends at {j}')
        if on[0] == a:
            return out
        out.append(on[0])


def within(edge, seed):
    """How many steps each place is inside a loop, counted down from nothing, starting from somewhere that is."""
    inside, now = {seed}, {seed}
    while now := {k for i in now for k in near[i] if k not in inside and k not in edge}:
        inside |= now
    d, now, step = {i: 0 for i in edge}, set(edge), 0
    while now := {k for i in now for k in near[i] if k in inside and k not in d}:
        step -= 1
        d.update({k: step for k in now})
    return d


mirror = {**{int(v): int(k) for k, v in twin.items()}, **{int(k): int(v) for k, v in twin.items()}}
# The edge of the lids: MakeHuman's left eye is where its x is positive, and the game's right eye is the other.
lid = [mirror[i] for i in loop(6785, 6784)]
c0, r0 = ball(usual)
lids = within(lid, mirror[8023])
now = set(lid)
folds = dict(lids)
for step in (1, 2, 3):
    now = {k for i in now for k in near[i] if k not in folds}
    folds.update({k: step for k in now})
# Where the red of the lips stops, starting from the middle of the upper one.
border = loop(455, max(near[455], key=lambda k: abs(usual[k, 0])))
lips = within(border, 523)
print('inside the lids', len(lids), 'and the lips', len(lips))


rim_ = [i for i, k in lips.items() if k == -5 and mean[i, 0] > -1e-4]
ends_ = max(rim_, key=lambda i: mean[i, 0])
mid_ = np.mean([mean[474, 1], mean[493, 1]])
above = {i for i in lips if mean[i, 1] > mid_ + (mean[ends_, 1] - mid_) * (mean[i, 0] / mean[ends_, 0]) ** 2}


def closed(p):
    """Brings the lips together. At rest they were a couple of millimetres apart."""
    top, low = [np.array(sorted((p[i] for i, k in lips.items() if k == -5 and p[i, 0] > -1e-4 and (i in above) == high), key=lambda q: q[0])) for high in (True, False)]
    out = p.copy()
    for i, k in lips.items():
        share = {-2: 0.15, -3: 0.45, -4: 0.8, -5: 1, -6: 1, -7: 0.8, -8: 0.5, -9: 0.2}.get(k)
        if share is None or p[i, 0] < -1e-4:
            continue
        x = p[i, 0]
        a, b = np.interp(x, top[:, 0], top[:, 1]), np.interp(x, low[:, 0], low[:, 1])
        up = i in above
        # The lower one comes most of the way.
        # A little too far, because they spring apart again when the mesh is made finer.
        out[i, 1] += share * (-(a - b) * 0.4 - 0.001 if up else (a - b) * 0.6 + 0.001)
        z = np.interp(x, top[:, 0], top[:, 2]) * 0.5 + np.interp(x, low[:, 0], low[:, 2]) * 0.5
        out[i, 2] += share * (z - np.interp(x, *(top if up else low)[:, [0, 2]].T))
    return out


def shutting(p, x0, r):
    """What the upper lid does to meet the lower one."""
    c = np.array([x0, *EYES[1:]])
    e = p[lid]
    order = np.argsort(e[:, 0])
    a, z = order[0], order[-1]
    walk = [(a + k) % len(lid) for k in range(len(lid))]
    one, two = walk[1:walk.index(z)], walk[walk.index(z) + 1:]
    top, low = (one, two) if e[one, 1].mean() > e[two, 1].mean() else (two, one)
    ends = [a, z]
    lower = sorted(ends + list(low), key=lambda k: e[k, 0])
    line = lambda x: np.interp(x, e[lower, 0], e[lower, 1])
    upper = np.array(sorted(top, key=lambda k: e[k, 0]))
    move = np.zeros((len(upper), 3))
    for j, k in enumerate(upper):
        q = e[k].copy()
        far = np.linalg.norm(q - c)
        q[1] = line(q[0]) + 0.0002
        q[2] = c[2] - np.sqrt(max(far ** 2 - (q[0] - c[0]) ** 2 - (q[1] - c[1]) ** 2, 0))
        move[j] = q - e[k]
    out = np.zeros_like(p)
    share = {-3: 0.3, -2: 0.7, -1: 1, 0: 1, 1: 0.84, 2: 0.46, 3: 0.14}
    for i, ring in folds.items():
        if ring not in share or p[i, 0] < 0 or i in [lid[k] for k in ends]:
            continue
        # Only what's over the opening goes down with it.
        if i in lid and i not in [lid[k] for k in upper]:
            continue
        if i not in lid and p[i, 1] < np.interp(p[i, 0], e[lower, 0], (e[lower, 1] + np.interp(e[lower, 0], e[upper, 0], e[upper, 1], left=0, right=0).clip(e[lower, 1])) / 2):
            continue
        out[i] = share[ring] * np.array([np.interp(p[i, 0], e[upper, 0], move[:, k], left=0, right=0) for k in range(3)])
    return out


# ---------- Less light gets into some places than others ----------

def open_to(p, quads):
    """How much of the sky each of the kept places sees, without anything in the first few centimetres."""
    tri = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
    a, e1, e2 = p[tri[:, 0]], p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]
    face = np.cross(e1, e2)
    normal = np.zeros_like(p)
    for k in range(3):
        np.add.at(normal, tri[:, k], face)
    normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-12
    middle_ = a + (e1 + e2) / 3
    k = np.arange(96) + 0.5
    lat, turn = 1 - 2 * k / 96, np.pi * (1 + 5 ** 0.5) * k
    rays = np.c_[np.cos(turn) * np.sqrt(1 - lat ** 2), np.sin(turn) * np.sqrt(1 - lat ** 2), lat]
    out = {}
    for i in right:
        o = p[i] + normal[i] * 0.0006
        close = np.linalg.norm(middle_ - o, axis=1) < 0.07
        A, B, C = a[close], e1[close], e2[close]
        d = rays[rays @ normal[i] > 0.02]
        P = np.cross(d[:, None], C[None])
        det = (P * B[None]).sum(-1)
        det = np.where(np.abs(det) < 1e-14, 1e-14, det)
        T = (o - A)[None]
        u = (P * T).sum(-1) / det
        Q = np.cross(T, B[None])
        v = (Q * d[:, None]).sum(-1) / det
        t = (Q * C[None]).sum(-1) / det
        hit = (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 1e-5) & (t < 0.06)
        reach = np.where(hit, t, 0.06).min(1) / 0.06
        w = d @ normal[i]
        out[i] = float((w * reach ** 0.6).sum() / w.sum())
    return out


# ---------- Into a file ----------

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


count = defaultdict(int)
for q in quads.tolist():
    for k in range(4):
        count[tuple(sorted((q[k], q[k - 1])))] += 1
hem = {i for e, c in count.items() if c == 1 for i in e}
low = np.array([i for i in hem])
# Everybody's neck is the same where it goes into the collar.
fit = smooth(mean[low, 1].min(), mean[low, 1].min() + 0.075, mean[:, 1])[:, None]

moves = {name: sum(k * body.shape(f'expression/units/caucasian/{shape}') for shape, k in what.items())[:n] * SCALE * [-1, 1, -1] for name, what in {
    'wide': {'mouth-corner-puller': 1}, 'round': {'mouth-pursing': 0.8, 'mouth-protusion': 0.35},
    'lift': {'eyebrows-left-up': 0.6, 'eyebrows-right-up': 0.6, 'eyebrows-left-inner-up': 0.4, 'eyebrows-right-inner-up': 0.4},
}.items()}

mean = closed(mean)
half = {int(v): k for k, v in enumerate(right)}
right = np.array(right)
strip = np.array([[half[i] for i in q] for q in quads.tolist() if all(i in half for i in q)])
heads, eyes, shut = [], [], []
for person in PEOPLE:
    recipe = dict(person)
    feel = recipe.pop('feel', {})
    v = body.person(**recipe)
    for shape, k in feel.items():
        v = v + k * body.shape(f'expression/units/caucasian/{shape}')
    p, x, r = placed(v)
    p = closed(p)
    p = mean + (p - mean) * fit
    heads.append((p - mean)[right])
    eyes.append((x, r))
    shut.append(shutting(p, x, r)[right])

shade = HERE / '.shade.json'
stamp = hashlib.sha1(mean.tobytes() + quads.tobytes()).hexdigest()
if not shade.exists() or json.loads(shade.read_text())['of'] != stamp:
    shade.write_text(json.dumps({'of': stamp, 'light': list(open_to(mean, quads).values())}))
light = json.loads(shade.read_text())['light']


def few(d, least=2e-5):
    """Only the places that move: which, and how far."""
    i = np.where(np.abs(d).max(1) > least)[0]
    return i, d[i]


parts = []
sizes = []


def put(x, unit=1.0):
    x = np.round(np.asarray(x, float) / unit).astype(int).ravel()
    assert np.abs(x).max(initial=0) < 32768, np.abs(x).max()
    parts.append(x.astype('<i2'))
    sizes.append(len(x))


put(strip)
put((mean[right] - EYES), UNIT)


def off(line, steps):
    """Steps inside a loop, below nothing, and outside it how far away it is, in millimetres."""
    a = mean[line]
    b = np.roll(a, -1, axis=0)
    out = []
    for i in right:
        if steps.get(i, 1) <= 0:
            out.append(steps[i])
            continue
        t = (((mean[i] - a) * (b - a)).sum(1) / ((b - a) ** 2).sum(1)).clip(0, 1)[:, None]
        out.append(min(60, np.linalg.norm(a + (b - a) * t - mean[i], axis=1).min() * 1000))
    return out


put(off(border, lips), 0.01)
put(off(lid, lids), 0.01)
put(np.array(light) * 1000)
put(jaw[right] * 1000)
ear = np.linalg.norm(body.shape('ears/r-ear-wing-incr')[:n], axis=1)
put((ear / ear.max() / 0.2).clip(0, 1)[right] * 1000)
for h in heads:
    put(h, UNIT)
put(eyes, UNIT)
# The edges of the lids, from the nose outwards: the upper one, then the lower.
e = mean[lid]
a, z = e[:, 0].argmin(), e[:, 0].argmax()
round_ = [(a + k) % len(lid) for k in range(len(lid))]
one, two = round_[:round_.index(z) + 1], [a] + round_[round_.index(z):][::-1]
for edge_ in sorted((one, two), key=lambda w: -e[w, 1].mean()):
    put([half[lid[k]] for k in edge_])
for d in shut + [moves[k][right] for k in ('wide', 'round', 'lift')]:
    i, by = few(d)
    put(i)
    put(by, UNIT)
for name in ('helper-upper-teeth', 'helper-lower-teeth', 'helper-tongue'):
    f = np.array(body.faces[name])
    ids = np.unique(f)
    whole = (usual[ids] - [0, c0[1], c0[2]]) * SCALE * [-1, 1, -1]
    put(np.searchsorted(ids, f))
    put(whole, UNIT)

all_ = np.concatenate(parts)
# High bytes and low bytes apart, because then they pack smaller.
raw = all_.astype('<u2')
packed = base64.b64encode(np.concatenate([(raw & 255).astype(np.uint8), (raw >> 8).astype(np.uint8)]).tobytes()).decode()
OUT.write_text(f"""/*
 * Everybody's head. Made by tools/faces/build.py, so change that and not this.
 *
 * Mixed from the MakeHuman project's body and face shapes, which their makers gave to the public domain (CC0 1.0):
 * https://github.com/makehumancommunity/makehuman, LICENSE.ASSETS.md. None of these is anybody in particular.
 */
export const HEADS = {len(PEOPLE)};
export const UNIT = 1 / {round(1 / UNIT)};
/** How many numbers there are in each part, in the order heads.ts reads them. */
export const SIZES = {json.dumps(sizes)};
export const PACKED = '{packed}';
""")
print(len(all_), 'numbers,', len(packed) // 1024, 'KB; eye', apart.round(4), radius.round(5), [tuple(np.round(e, 4)) for e in eyes][:3])
print('seam', mean[[474, 493, 455, 492]].round(4).tolist(), 'chin', mean[991].round(4), 'nose', mean[300 if 300 in used else 302].round(4), 'top', mean[right][:, 1].max().round(4), 'hem', mean[low].min(0).round(4), mean[low].max(0).round(4))
