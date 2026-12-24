import fitz, re, sys, json, os, glob, unicodedata

SRC = r"C:\Users\Usuario\Downloads\TRD SENA REGIONAL"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "parsed")
os.makedirs(OUT, exist_ok=True)

ELEC_PDF = re.compile(r"^El[e]?[c]?tr[oó]nico\s*/\s*\w+$", re.I)
ELEC_ANY = re.compile(r"^El[e]?[c]?tr[oó]nico", re.I)
MARK = {"g", "c", "a", "✔", "", "", "□", "■", "☐", "✓"}

def norm(s):
    return re.sub(r"\s+", " ", s).strip()

def page_lines(page):
    out = []
    d = page.get_text("dict")
    for b in d["blocks"]:
        for l in b.get("lines", []):
            t = "".join(s["text"] for s in l["spans"])
            if not t.strip():
                continue
            x0, y0, x1, y1 = l["bbox"]
            out.append({"t": norm(t), "x0": x0, "y0": y0, "x1": x1, "y1": y1, "yc": (y0 + y1) / 2})
    return out

def header_info(lines):
    subs = [l for l in lines if l["t"] in ("SUBSERIE", "SERIE SUBSERIE")]
    if not subs:
        return None
    sub = subs[0]
    lh = sub["y1"] - sub["y0"]
    if sub["t"] == "SERIE SUBSERIE":
        w = sub["x1"] - sub["x0"]
        serie = {"x0": sub["x0"], "x1": sub["x0"] + w * 0.32}
        subc = {"x0": sub["x0"] + w * 0.40, "x1": sub["x1"]}
    else:
        cand = [l for l in lines if l["t"] == "SERIE" and abs(l["yc"] - sub["yc"]) < 15 and l["x1"] < sub["x0"]]
        if not cand:
            return None
        serie = max(cand, key=lambda l: l["x1"])
        subc = sub
    body = [l for l in lines if l["y0"] > sub["y1"] and l["x0"] > subc["x1"] and ELEC_ANY.match(l["t"])]
    if not body:
        return None
    el_x0 = min(l["x0"] for l in body)
    return {"y": sub["y1"], "serie": serie, "sub": subc, "el_x0": el_x0, "lh": lh}

def meta(lines):
    m = {}
    for l in lines:
        if re.fullmatch(r"00\.\d{4}", l["t"]):
            m.setdefault("codes", []).append((l["yc"], l["t"]))
    return m

def parse(path):
    doc = fitz.open(path)
    entries = []  # sequence of dicts
    first_meta = None
    for pi, page in enumerate(doc):
        lines = page_lines(page)
        h = header_info(lines)
        if not h:
            continue
        if first_meta is None:
            # section/subsection header names: lines at x ~ fondo value column, rows FONDO..SUBSECCION
            labels = {l["t"]: l for l in lines if l["t"] in ("FONDO", "SUBFONDO", "SECCIÒN", "SECCIÓN", "SUBSECCIÒN", "SUBSECCIÓN")}
            vals = {}
            for k, lab in labels.items():
                cand = [l for l in lines if abs(l["yc"] - lab["yc"]) < 10 and l["x0"] > lab["x1"] + 20 and l["x0"] < h["el_x0"] - 50]
                cand.sort(key=lambda l: l["x0"])
                vals[k.replace("Ò", "Ó")] = cand[0]["t"] if cand else ""
            codes = sorted([(l["yc"], l["t"]) for l in lines if re.fullmatch(r"00(\.\d{4})?", l["t"]) and l["y0"] < h["y"]])
            first_meta = {"labels": vals, "codes": [c[1] for c in codes]}
        body = [l for l in lines if l["y0"] > h["y"] + 2]
        ser_x0, ser_x1 = h["serie"]["x0"] - 25, h["serie"]["x1"] + 20
        sub_x0, sub_x1 = h["sub"]["x0"] - 25, h["sub"]["x1"] + 15
        name_x0, name_x1 = h["sub"]["x1"] + 3, h["el_x0"] - 10
        el_x0, el_x1 = h["el_x0"] - 5, h["el_x0"] + 200
        # skip footer / convenciones
        conv = [l for l in body if l["t"].startswith("CONVENCIONES") or l["t"] == "VIÑETAS"]
        ymax = min([l["y0"] for l in conv], default=1e9)
        footer = [l for l in body if re.match(r"^P[aá]gina \d+ de \d+", l["t"]) or re.match(r"^No\. \d+ DE \d+", l["t"])]
        body = [l for l in body if l["y0"] < ymax - 2]
        anchors = []
        for l in body:
            xc = (l["x0"] + l["x1"]) / 2
            if ser_x0 <= xc <= ser_x1 and re.fullmatch(r"\d{2}", l["t"]):
                anchors.append({"k": "serie", "code": l["t"], "y": l["yc"]})
            elif sub_x0 <= xc <= sub_x1 and re.fullmatch(r"\d{2}\.\d{2}", l["t"]):
                anchors.append({"k": "sub", "code": l["t"], "y": l["yc"]})
            elif el_x0 - 20 <= l["x0"] and l["x1"] <= el_x1 + 20 and ELEC_PDF.match(l["t"].replace(" ", "")):
                anchors.append({"k": "tipo", "y": l["yc"]})
        # standalone 'a' markers / inline markers for typologies lacking elect token
        for l in body:
            if name_x0 - 40 <= l["x0"] <= name_x1:
                t = l["t"]
                is_a = t in ("a", "✔", "") or re.match(r"^[a✔] \S", t)
                if is_a and not any(abs(a["y"] - l["yc"]) < h["lh"] * 1.2 for a in anchors):
                    anchors.append({"k": "tipo", "y": l["yc"]})
        anchors.sort(key=lambda a: a["y"])
        if not anchors:
            continue
        # name column lines
        groups = {i: [] for i in range(len(anchors))}
        for l in body:
            if not (name_x0 - 40 <= l["x0"] and l["x0"] <= name_x1 and l["x1"] <= h["el_x0"] + 30):
                continue
            t = l["t"]
            if t in MARK:
                continue
            if re.match(r"^Modalidad\b", t, re.I) or re.match(r"^Área ", t) or t.startswith("Area "):
                continue
            t = re.sub(r"^[gca✔□■] ", "", t)
            # nearest anchor
            best = min(range(len(anchors)), key=lambda i: abs(anchors[i]["y"] - l["yc"]))
            if abs(anchors[best]["y"] - l["yc"]) > h["lh"] * 3.5:
                continue
            groups[best].append(l | {"t": t})
        for i, a in enumerate(anchors):
            ls = sorted(groups[i], key=lambda l: l["yc"])
            clusters = []
            for l in ls:
                if clusters and l["yc"] - clusters[-1][0]["yc"] < h["lh"] * 0.5:
                    clusters[-1].append(l)
                else:
                    clusters.append([l])
            ordered = [l for c in clusters for l in sorted(c, key=lambda z: z["x0"])]
            name = norm(" ".join(l["t"] for l in ordered))
            entries.append({"k": a["k"], "code": a.get("code"), "name": name, "page": pi + 1})
    # build tree
    series = []
    cur_s = cur_sub = None
    for e in entries:
        if e["k"] == "serie":
            ex = [s for s in series if s["code"] == e["code"]]
            if ex:
                cur_s = ex[0]
            else:
                cur_s = {"code": e["code"], "name": e["name"].upper(), "subseries": [], "typologies": []}
                series.append(cur_s)
            cur_sub = None
        elif e["k"] == "sub":
            if cur_s is None:
                continue
            ex = [x for x in cur_s["subseries"] if x["code"] == e["code"]]
            if ex:
                cur_sub = ex[0]
            else:
                cur_sub = {"code": e["code"], "name": e["name"], "typologies": []}
                cur_s["subseries"].append(cur_sub)
        else:
            if not e["name"]:
                continue
            tgt = cur_sub if cur_sub else cur_s
            if tgt is None:
                continue
            if e["name"].lower() not in [t.lower() for t in tgt["typologies"]]:
                tgt["typologies"].append(e["name"])
    return {"file": os.path.basename(path), "meta": first_meta, "series": series}

if __name__ == "__main__":
    for f in sorted(glob.glob(os.path.join(SRC, "*.pdf"))):
        r = parse(f)
        name = os.path.basename(f)[:-4]
        json.dump(r, open(os.path.join(OUT, name + ".json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        ns = len(r["series"]); nsub = sum(len(s["subseries"]) for s in r["series"])
        nt = sum(len(s["typologies"]) + sum(len(x["typologies"]) for x in s["subseries"]) for s in r["series"])
        print(f"{name}: meta={r['meta']} series={ns} sub={nsub} tipos={nt}")
