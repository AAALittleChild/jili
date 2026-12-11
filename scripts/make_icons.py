"""生成 PWA 所需的 PNG 图标（Chrome 安装要求 192/512，iOS 要求 180）。

一次性脚本：产物提交进仓库，运行时不需要 Python。
用法：python scripts/make_icons.py
"""

from PIL import Image, ImageDraw

BG = (11, 15, 22)
CYAN = (76, 194, 255)
GREEN = (110, 231, 168)

SIZES = [(192, "public/icon-192.png"), (512, "public/icon-512.png"), (180, "public/icon-180.png")]

SCALE = 4  # 先放大画，再降采样，边缘更干净


def draw_icon(size):
    s = size * SCALE
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 圆角背景
    radius = int(s * 0.22)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=radius, fill=BG)

    # 文档轮廓
    left = int(s * 0.20)
    top = int(s * 0.17)
    right = int(s * 0.61)
    bottom = int(s * 0.69)
    d.rounded_rectangle(
        [left, top, right, bottom],
        radius=int(s * 0.06),
        outline=CYAN,
        width=max(2, int(s * 0.047)),
    )

    # 三条内容线
    line_w = max(2, int(s * 0.047))
    for index, (x1, x2, alpha) in enumerate(
        [(0.31, 0.52, 1.0), (0.31, 0.47, 0.7), (0.31, 0.42, 0.4)]
    ):
        y = int(s * (0.33 + index * 0.125))
        color = tuple(int(c * alpha + BG[i] * (1 - alpha)) for i, c in enumerate(CYAN))
        d.line([int(s * x1), y, int(s * x2), y], fill=color, width=line_w)

    # 放大镜
    cx, cy = int(s * 0.67), int(s * 0.64)
    r = int(s * 0.14)
    ring = max(2, int(s * 0.047))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=GREEN, width=ring)
    d.line(
        [cx + int(r * 0.72), cy + int(r * 0.72), cx + int(r * 1.55), cy + int(r * 1.55)],
        fill=GREEN,
        width=ring + 1,
    )

    return img.resize((size, size), Image.LANCZOS)


for size, path in SIZES:
    draw_icon(size).save(path, "PNG")
    print(f"saved {path} ({size}x{size})")
