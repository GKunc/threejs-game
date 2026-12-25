"""Reads MakeHuman's CC0 body and face shapes, and mixes them into people.

Only its data is used, none of its code: https://github.com/makehumancommunity/makehuman (LICENSE.ASSETS.md, CC0 1.0).
"""
import json
from pathlib import Path

import numpy as np


class Body:
    def __init__(self, home: Path):
        self.home = home
        verts, faces, group = [], {}, 'body'
        for line in (home / '3dobjs/base.obj').read_text().splitlines():
            if line.startswith('v '):
                verts.append([float(n) for n in line.split()[1:4]])
            elif line.startswith('g '):
                group = line[2:].strip()
            elif line.startswith('f '):
                faces.setdefault(group, []).append([int(c.split('/')[0]) - 1 for c in line.split()[1:]])
        self.base = np.array(verts)
        self.faces = faces
        self.seen = {}

    def shape(self, name: str) -> np.ndarray:
        """How far one of the shapes moves everything."""
        if name not in self.seen:
            d = np.zeros_like(self.base)
            for line in (self.home / 'targets' / f'{name}.target').read_text().splitlines():
                if line and line[0] != '#':
                    i, x, y, z = line.split()
                    d[int(i)] = [float(x), float(y), float(z)]
            self.seen[name] = d
        return self.seen[name]

    def weights(self) -> dict[str, np.ndarray]:
        out = {}
        for bone, pairs in json.loads((self.home / 'rigs/default_weights.mhw').read_text())['weights'].items():
            w = np.zeros(len(self.base))
            for i, k in pairs:
                w[int(i)] = k
            out[bone] = w
        return out

    def person(self, woman: bool, age: float, roots: dict[str, float], heavy: float = 0, strong: float = 0, **details: float) -> np.ndarray:
        """`age` is 0 at twenty-five and 1 at ninety. A detail is a shape's name with _ for the slash, or a pair of them, `x:decr|incr`, by its sign."""
        sex = 'female' if woman else 'male'
        v = self.base.copy()
        total = sum(roots.values())
        for when, k in (('young', 1 - age), ('old', age)):
            if k <= 0:
                continue
            for root, share in roots.items():
                v += k * share / total * self.shape(f'macrodetails/{root}-{sex}-{when}')
            for m, mk in ((('max' if strong > 0 else 'min') + 'muscle', abs(strong)), ('averagemuscle', 1 - abs(strong))):
                for w, wk in ((('max' if heavy > 0 else 'min') + 'weight', abs(heavy)), ('averageweight', 1 - abs(heavy))):
                    if mk * wk > 0:
                        v += k * mk * wk * self.shape(f'macrodetails/universal-{sex}-{when}-{m}-{w}')
        for name, k in details.items():
            v += abs(k) * self.detail(name, k)
        return v

    PAIRS = {'decr': 'incr', 'down': 'up', 'in': 'out', 'backward': 'forward', 'concave': 'convex', 'compress': 'uncompress'}

    def detail(self, name: str, k: float) -> np.ndarray:
        where, what = name.split('_', 1)
        what = what.replace('_', '-')
        d = np.zeros_like(self.base)
        part = {'eyes': 'eye', 'ears': 'ear'}.get(where, where)
        for side in ('l-', 'r-') if where in ('eyes', 'cheek', 'ears') else ('',):
            stem = f'{where}/{side}{part}-{what}'
            if (self.home / 'targets' / f'{stem}.target').exists():
                d += self.shape(stem)
                continue
            for low, high in self.PAIRS.items():
                if (self.home / 'targets' / f'{stem}-{low}.target').exists():
                    d += self.shape(f'{stem}-{high if k > 0 else low}')
                    break
            else:
                raise KeyError(stem)
        return d
