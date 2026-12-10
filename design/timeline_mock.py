"""生成三个时间轴方案的效果对比图（仅示意布局，不含真实数据）。"""
from PIL import Image, ImageDraw, ImageFont

W, H = 1280, 800

BG = (11, 15, 22)
PANEL = (20, 26, 36)
PANEL2 = (18, 24, 33)
LINE = (37, 48, 64)
TEXT = (230, 237, 246)
MUTED = (139, 155, 176)
ACCENT = (76, 194, 255)
L4 = (255, 93, 115)
L3 = (255, 184, 77)
L2 = (102, 217, 239)
L1 = (110, 231, 168)

FONT = "C:/Windows/Fonts/msyh.ttc"


def f(size, bold=False):
    try:
        return ImageFont.truetype(FONT, size, index=0)
    except Exception:
        return ImageFont.load_default()


def box(d, x, y, w, h, fill=PANEL, outline=LINE, r=10, width=1):
    d.rounded_rectangle([x, y, x + w, y + h], radius=r, fill=fill, outline=outline, width=width)


def txt(d, x, y, s, size=13, color=MUTED, bold=False, anchor="la"):
    d.text((x, y), s, font=f(size, bold), fill=color, anchor=anchor)


def chrome(d, title, subtitle, highlight=None):
    """页头 + 工具栏 + 统计卡：三个方案共用"""
    txt(d, 40, 28, "迹理", 26, TEXT, True)
    txt(d, 40, 64, "可解释的本地文件隐私检索 · 不上传任何文件内容", 12, MUTED)
    box(d, W - 130, 34, 90, 28, PANEL, LINE, 14)
    txt(d, W - 85, 48, "示例数据", 11, ACCENT, anchor="mm")

    y = 100
    box(d, 40, y, W - 80, 40, PANEL, LINE)
    txt(d, 58, y + 20, "去年的发票", 14, TEXT, anchor="lm")
    bx = W - 420
    for label, w, primary in [("检索", 66, True), ("加载示例", 88, False), ("选择本地目录…", 120, False), ("导出报告", 88, False)]:
        box(d, bx, y + 5, w, 30, ACCENT if primary else PANEL, ACCENT if primary else LINE)
        txt(d, bx + w / 2, y + 20, label, 12, (6, 18, 28) if primary else TEXT, anchor="mm")
        bx += w + 10

    y = 158
    stats = [("14", "扫描文件", TEXT), ("3", "L4 机密", L4), ("7", "L3 敏感", L3), ("3", "L2 一般", L2), ("1", "L1 安全", L1)]
    cw = (W - 80 - 4 * 10) / 5
    for i, (num, label, color) in enumerate(stats):
        x = 40 + i * (cw + 10)
        box(d, x, y, cw, 64)
        txt(d, x + 14, y + 12, num, 22, color, True)
        txt(d, x + 14, y + 42, label, 11, MUTED)
    return y + 64


def panes(d, top, list_h=250):
    """左清单 + 右证据，时间轴方案里作为背景板"""
    left_w = int((W - 80) * 0.56)
    box(d, 40, top, left_w, list_h)
    txt(d, 58, top + 18, "文件清单", 13, MUTED, True)
    rows = [
        ("L3", L3, "发票_上海酒店_2026-06.pdf", "Download · 720 KB · 2026-06-28 09:50"),
        ("L3", L3, "发票_北京出差_2025-11.pdf", "Download · 640 KB · 2025-11-22 18:05"),
        ("L3", L3, "工商银行_工资流水.pdf", "Download · 5.0 MB · 2026-03-02 10:20"),
        ("L2", L2, "项目周报_W27.pdf", "Documents · 1.5 MB · 2026-07-04 17:30"),
    ]
    ry = top + 44
    for level, color, name, meta in rows:
        box(d, 56, ry, 16, 16, (40, 22, 30) if level == "L4" else (32, 30, 20), (0, 0, 0), 4)
        txt(d, 64, ry + 8, level[1], 9, color, True, anchor="mm")
        txt(d, 84, ry + 2, name, 12, TEXT)
        txt(d, 84, ry + 20, meta, 10, MUTED)
        ry += 50

    right_x = 40 + left_w + 20
    right_w = W - 40 - right_x
    box(d, right_x, top, right_w, list_h)
    txt(d, right_x + 18, top + 18, "判定证据", 13, MUTED, True)
    txt(d, right_x + 18, top + 46, "点左边任意一条，查看它的等级依据与得分构成。", 11, MUTED)
    return top + list_h


def chips(d, x, y, labels):
    for i, (label, w) in enumerate(labels):
        box(d, x, y, w, 22, PANEL2, LINE, 11)
        txt(d, x + w / 2, y + 11, label, 10, ACCENT, anchor="mm")
        x += w + 8


def timeline_strip(d, x, y, w, h, months, active=None):
    """横向时间轴：月份柱状"""
    box(d, x, y, w, h, PANEL2, LINE, 10)
    txt(d, x + 14, y + 10, "时间分布", 11, MUTED, True)
    inner_x = x + 14
    inner_w = w - 28
    bw = inner_w / len(months)
    base = y + h - 16
    for i, (label, value) in enumerate(months):
        bh = int((base - (y + 30)) * value)
        bx = inner_x + i * bw + bw * 0.2
        color = ACCENT if active == i else (60, 96, 128)
        d.rounded_rectangle([bx, base - bh, bx + bw * 0.6, base], radius=2, fill=color)
        txt(d, bx + bw * 0.3, base + 2, label, 8, MUTED, anchor="ma")


def note(d, text, y):
    txt(d, 40, y, text, 11, MUTED)


def save(img, name):
    img.save(name, "PNG")
    print("saved", name)


# ---------------------------------------------------------------- 方案 1
img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)
txt(d, 40, 8, "方案 1 · 清单上方一条横向时间轴", 12, ACCENT, True)
bottom = chrome(d, "迹理", "")
chips(d, 40, bottom + 8, [("放宽年份 2025 +2", 120)])
ty = bottom + 40
timeline_strip(d, 40, ty, W - 80, 62, [("1", .2), ("2", .35), ("3", .5), ("4", .3), ("5", .25), ("6", .8), ("7", .6), ("8", .2), ("9", .15), ("10", .3), ("11", .9), ("12", .45)], active=10)
panes(d, ty + 62 + 14, 240)
note(d, "时间轴常驻在清单上方，宽 100%，高度约 60px；点某个月份 → 搜索框填入「去年11月」并重搜。", 772)
save(img, "design/option-1.png")

# ---------------------------------------------------------------- 方案 2
img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)
txt(d, 40, 8, "方案 2 · 页面底部单独一块（年 / 月两级）", 12, ACCENT, True)
bottom = chrome(d, "迹理", "")
chips(d, 40, bottom + 8, [("放宽年份 2025 +2", 120)])
panes(d, bottom + 40, 230)
ty = bottom + 40 + 230 + 14
box(d, 40, ty, W - 80, 150, PANEL2, LINE, 10)
txt(d, 56, ty + 12, "时间分布 · 2025 年", 11, MUTED, True)
base = ty + 132
for i, (label, value) in enumerate([("2024", .35), ("2025", .9), ("2026", .55)]):
    bx = 90 + i * 90
    bh = int(90 * value)
    d.rounded_rectangle([bx, base - bh, bx + 46, base], radius=3, fill=ACCENT if label == "2025" else (60, 96, 128))
    txt(d, bx + 23, base + 4, label, 9, MUTED, anchor="ma")
for i, (label, value) in enumerate([(".2", .5), ("1", .2), ("2", .3), ("3", .8), ("4", .4), ("5", .6), ("6", .9), ("7", .3), ("8", .2), ("9", .4), ("10", .7), ("11", .5)]):
    bx = 420 + i * 55
    bh = int(90 * value)
    d.rounded_rectangle([bx, base - bh, bx + 26, base], radius=2, fill=(60, 96, 128))
    txt(d, bx + 13, base + 4, label, 8, MUTED, anchor="ma")
note(d, "时间轴作为独立区块放在页面下方，可画年/月两级；需要向下滚动才能看到。", 772)
save(img, "design/option-2.png")

# ---------------------------------------------------------------- 方案 3
img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)
txt(d, 40, 8, "方案 3 · 顶部「列表 / 时间」视图切换", 12, ACCENT, True)
bottom = chrome(d, "迹理", "")
# 视图切换
sx = 40
box(d, sx, bottom + 10, 76, 26, ACCENT, ACCENT, 13)
txt(d, sx + 38, bottom + 23, "列表", 11, (6, 18, 28), anchor="mm")
box(d, sx + 82, bottom + 10, 76, 26, PANEL, LINE, 13)
txt(d, sx + 120, bottom + 23, "时间", 11, TEXT, anchor="mm")

ty = bottom + 50
box(d, 40, ty, W - 80, 300, PANEL, LINE, 12)
txt(d, 58, ty + 16, "时间视图 · 2025 年 11 月（12 个文件，其中 L3 2 个）", 12, TEXT, True)
base = ty + 250
for i, (label, value) in enumerate([("2024", .3), ("2025", .85), ("2026", .5)]):
    bx = 90 + i * 110
    bh = int(180 * value)
    d.rounded_rectangle([bx, base - bh, bx + 56, base], radius=4, fill=ACCENT if label == "2025" else (60, 96, 128))
    txt(d, bx + 28, base + 6, label, 10, MUTED, anchor="ma")
for i, (label, value) in enumerate([("1", .3), ("2", .15), ("3", .8), ("4", .4), ("5", .25), ("6", .9), ("7", .55), ("8", .2), ("9", .35), ("10", .5), ("11", .95), ("12", .4)]):
    bx = 460 + i * 62
    bh = int(180 * value)
    d.rounded_rectangle([bx, base - bh, bx + 30, base], radius=3, fill=(60, 96, 128))
    txt(d, bx + 15, base + 6, label, 9, MUTED, anchor="ma")
note(d, "切换后整页变成时间视图，清单被替换；点柱子 → 填入查询并切回列表视图。改动最大，也最像成熟产品。", 772)
save(img, "design/option-3.png")
