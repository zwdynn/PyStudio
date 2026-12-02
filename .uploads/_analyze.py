import re, sys, collections

path = sys.argv[1]
lines = open(path, encoding='utf-8', errors='replace').read().splitlines()

wire_re = re.compile(r'<wire from="\((-?\d+),(-?\d+)\)" to="\((-?\d+),(-?\d+)\)"')
comp_re = re.compile(r'<comp (?:lib="(\d+)" )?loc="\((-?\d+),(-?\d+)\)" name="([^"]+)"')
attr_re = re.compile(r'<a name="([^"]+)" val="([^"]*)"')

# collect wire endpoints
pts = []
for i, l in enumerate(lines):
    m = wire_re.search(l)
    if m:
        x1, y1, x2, y2 = map(int, m.groups())
        pts.append((i, x1, y1, x2, y2))

# collect comps with attrs
comps = []
i = 0
while i < len(lines):
    m = comp_re.search(lines[i])
    if m:
        lib, x, y, name = m.group(1), int(m.group(2)), int(m.group(3)), m.group(4)
        attrs = {}
        j = i + 1
        while j < len(lines) and '</comp>' not in lines[j]:
            am = attr_re.search(lines[j])
            if am:
                attrs[am.group(1)] = am.group(2)
            j += 1
        comps.append((i, lib, x, y, name, attrs))
        i = j
    i += 1

target = sys.argv[2] if len(sys.argv) > 2 else 'Splitter'
for c in comps:
    if c[4] != target:
        continue
    idx, lib, x, y, name, attrs = c
    near = []
    for (li, x1, y1, x2, y2) in pts:
        for (px, py) in ((x1, y1), (x2, y2)):
            if abs(px - x) <= 70 and abs(py - y) <= 70:
                near.append((px - x, py - y))
                break
    key = tuple(sorted(set(near)))
    print(f"line {idx+1} loc=({x},{y}) facing={attrs.get('facing')} fanout={attrs.get('fanout')} incoming={attrs.get('incoming')} appear={attrs.get('appear')} -> offsets {key}")
