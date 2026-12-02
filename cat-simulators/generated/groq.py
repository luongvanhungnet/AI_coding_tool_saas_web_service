def draw(c, t):
    # canvas size 360x200, ground at y=150
    w, h, g = 360, 200, 150
    # ---------- background (parallax hills) ----------
    # two layers moving left at different speeds, wrap at width
    for col, speed, height in ((0x77aadd, 30, 60), (0x5588bb, 60, 36)):
        offset = (t * speed) % w
        # three hills per layer, spaced by w
        for n in range(-1, 3):
            x0 = n * w - offset
            points = [
                x0, g,
                x0 + w * 0.25, g - height,
                x0 + w * 0.5, g,
                x0 + w * 0.75, g - height * 0.6,
                x0 + w, g,
            ]
            c.create_polygon(points, fill=col, outline='')
    # ---------- ground line ----------
    c.create_line(0, g, w, g, fill=0x444444, width=2)

    # ---------- cat ----------
    cx, cy = 100, g - 20          # body centre
    body_w, body_h = 40, 20
    head_r = 10
    # body
    c.create_oval(cx - body_w/2, cy - body_h/2,
                  cx + body_w/2, cy + body_h/2,
                  fill=0x222222, outline='')
    # head (silhouette)
    c.create_oval(cx + body_w/2 - head_r, cy - body_h/2 - head_r,
                  cx + body_w/2 + head_r, cy - body_h/2 + head_r,
                  fill=0x222222, outline='')
    # ears
    ear_sz = 4
    c.create_polygon(
        cx + body_w/2 + head_r - ear_sz, cy - body_h/2 - head_r,
        cx + body_w/2 + head_r, cy - body_h/2 - head_r - ear_sz,
        cx + body_w/2 + head_r + ear_sz, cy - body_h/2 - head_r,
        fill=0x222222, outline='')

    # tail (simple curved line)
    tail_len = 30
    tail_ang = math.sin(t*3)*0.4 + 0.8
    tx0, ty0 = cx - body_w/2, cy
    tx1 = tx0 - tail_len * math.cos(tail_ang)
    ty1 = ty0 - tail_len * math.sin(tail_ang)
    c.create_line(tx0, ty0, tx1, ty1, fill=0x222222, width=4)

    # legs (four, simple lines, gait cycle)
    leg_cycle = 2.0                     # seconds per full stride
    phase = (t % leg_cycle) / leg_cycle # 0‑1
    stride = math.sin(phase * 2 * math.pi)  # -1..1
    leg_len = 12
    # front left / rear right (in phase)
    for sign, dx in ((1, -12), (-1, 12)):
        ang = stride * 0.4 * sign
        x0 = cx + dx
        y0 = cy + body_h/2
        x1 = x0 + leg_len * math.sin(ang)
        y1 = y0 + leg_len * math.cos(ang)
        c.create_line(x0, y0, x1, y1, fill=0x222222, width=4)
    # front right / rear left (opposite phase)
    for sign, dx in ((-1, 12), (1, -12)):
        ang = -stride * 0.4 * sign
        x0 = cx + dx
        y0 = cy + body_h/2
        x1 = x0 + leg_len * math.sin(ang)
        y1 = y0 + leg_len * math.cos(ang)
        c.create_line(x0, y0, x1, y1, fill=0x222222, width=4)

    # ---------- dust puff when paws hit ground ----------
    # emit a small puff every half stride when leg is near vertical
    if abs(stride) < 0.1:
        for i in range(3):
            px = cx + (-12 if stride>0 else 12) + (i-1)*4
            py = g
            r = 3 + i
            c.create_oval(px-r, py-r, px+r, py+r,
                          fill=0xaaaaaa, outline='')

