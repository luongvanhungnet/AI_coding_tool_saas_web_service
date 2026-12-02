def draw(c, t):
    # --- palette: dusk prairie ---
    sky_top, sky_bot = "#2b1e3d", "#c96a4a"
    sun_col, haze = "#f6c877", "#8f4a3c"
    hill_far, hill_mid = "#4a3146", "#2f2033"
    grass_dark, grass_light = "#1a1620", "#252030"
    ground_line = "#0d0b10"
    cat_body, cat_shade = "#0a0810", "#1f1a2a"
    dust1, dust2 = "#c9a878", "#8a6a50"

    W, H = 360, 200
    ground_y = 138

    # --- sky gradient (banded) ---
    bands = 10
    for i in range(bands):
        y0 = int(i * ground_y / bands)
        y1 = int((i + 1) * ground_y / bands)
        f = i / (bands - 1.0)
        r = int(0x2b + (0xc9 - 0x2b) * f)
        g = int(0x1e + (0x6a - 0x1e) * f)
        b = int(0x3d + (0x4a - 0x3d) * f)
        col = "#%02x%02x%02x" % (r, g, b)
        c.create_rectangle(0, y0, W, y1 + 1, fill=col, outline=col)

    # --- sun ---
    sun_x = 90
    sun_y = 70
    c.create_oval(sun_x - 22, sun_y - 22, sun_x + 22, sun_y + 22,
                  fill=sun_col, outline="")

    # --- far hills (slow parallax) ---
    shift_far = (t / 6.0) * 40.0
    for k in range(3):
        base = 96 - k * 4
        col = hill_far if k % 2 == 0 else "#5a3c4f"
        pts = []
        x = -40
        while x <= W + 40:
            yy = base + int(6 * math.sin((x + shift_far * 0.4 + k * 30) * 0.05))
            pts.append((x, yy))
            x += 20
        pts.append((W + 40, ground_y - 12))
        pts.append((-40, ground_y - 12))
        c.create_polygon(pts, fill=col, outline=col)

    # --- mid hills ---
    shift_mid = (t / 6.0) * 70.0
    pts = []
    x = -40
    while x <= W + 40:
        yy = 112 + int(8 * math.sin((x + shift_mid) * 0.06))
        pts.append((x, yy))
        x += 18
    pts.append((W + 40, ground_y))
    pts.append((-40, ground_y))
    c.create_polygon(pts, fill=hill_mid, outline=hill_mid)

    # --- ground band ---
    c.create_rectangle(0, ground_y, W, H, fill=grass_dark, outline=grass_dark)
    # scattered grass tufts, cyclic scroll
    scroll = (t / 6.0) * 360.0
    for i in range(14):
        gx = int((i * 28 + scroll * 0.9) % (W + 30)) - 15
        gy = ground_y + 6 + (i * 7) % 34
        c.create_line(gx, gy, gx + 2, gy - 5, fill=grass_light)
        c.create_line(gx + 4, gy, gx + 3, gy - 4, fill=grass_light)

    # --- contrasting ground line ---
    c.create_rectangle(0, ground_y - 2, W, ground_y + 1,
                       fill=ground_line, outline=ground_line)

    # --- dust puffs (cyclic) ---
    for i in range(6):
        phase = (t / 6.0 + i / 6.0) % 1.0
        dx = 200 - phase * 60
        dy = ground_y - 4 + int(3 * math.sin(phase * 6.28))
        r = int(2 + phase * 6)
        col = dust1 if i % 2 == 0 else dust2
        c.create_oval(dx - r, dy - r, dx + r, dy + r, fill=col, outline="")

    # --- running cat (side view, right-facing) ---
    # gait: 6s loop -> cycles
    ph = (t / 6.0) * 4.0 * math.pi
    cx = 150
    cy = ground_y - 26

    # body: gather (compress) & stretch (extend) using sin
    stretch = 6 * math.sin(ph)
    bob = int(2 * math.sin(ph * 2))

    body_x = cx
    body_y = cy + bob
    body_w = 66 + int(stretch)
    body_h = 22 - int(stretch * 0.4)

    # tail (behind body)
    tail_swing = 10 * math.sin(ph + 1.2)
    c.create_line(body_x - body_w // 2, body_y - 2,
                  body_x - body_w // 2 - 12, body_y - 8 + tail_swing,
                  body_x - body_w // 2 - 20, body_y - 2 + tail_swing * 1.4,
                  fill=cat_body, width=3, smooth=1)

    # legs (four, animated: two back, two front)
    leg_phase = ph
    for i, off in enumerate((-1.4, -0.8, 0.8, 1.4)):
        lx = body_x + int(off * body_w * 0.32)
        swing = math.sin(leg_phase + i * 1.9) * 10
        knee_x = lx + int(swing * 0.4)
        knee_y = body_y + body_h // 2 + 4
        foot_x = lx + int(swing)
        foot_y = ground_y - 2 - int(max(0, math.sin(leg_phase + i * 1.9)) * 6)
        c.create_line(lx, body_y + body_h // 3, knee_x, knee_y,
                      fill=cat_body, width=4)
        c.create_line(knee_x, knee_y, foot_x, foot_y, fill=cat_body, width=3)
        c.create_oval(foot_x - 2, foot_y - 1, foot_x + 2, foot_y + 2,
                      fill=cat_body, outline="")

    # body oval
    c.create_oval(body_x - body_w // 2, body_y - body_h // 2,
                  body_x + body_w // 2, body_y + body_h // 2,
                  fill=cat_body, outline=cat_shade)

    # neck/chest
    c.create_oval(body_x + body_w // 2 - 14, body_y - 12,
                  body_x + body_w // 2 + 6, body_y + 8,
                  fill=cat_body, outline="")

    # head
    hx = body_x + body_w // 2 + 8
    hy = body_y - 10
    c.create_oval(hx - 9, hy - 9, hx + 9, hy + 9,
                  fill=cat_body, outline=cat_shade)

    # ears (two triangles)
    c.create_polygon(hx - 7, hy - 6, hx - 3, hy - 16, hx + 1, hy - 6,
                     fill=cat_body, outline="")
    c.create_polygon(hx + 1, hy - 7, hx + 5, hy - 15, hx + 8, hy - 5,
                     fill=cat_body, outline="")

    # eye (small lighter dot)
    c.create_oval(hx + 1, hy - 3, hx + 5, hy + 1,
                  fill="#c0a070", outline="")

    # muzzle accent
    c.create_arc(hx + 2, hy + 2, hx + 9, hy + 8,
                 start=200, extent=90, style="arc",
                 outline=cat_shade)
