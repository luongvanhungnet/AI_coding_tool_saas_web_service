def draw(c, t):
    w, h = 360, 200
    p = (t / 6.0) * 2 * math.pi
    
    # Sky
    c.create_rectangle(0, 0, w, 130, fill="#1a1c2e", outline="")
    # Stars
    for i in range(12):
        sx = (i * 43 + int(t * 10)) % w
        sy = (i * 17) % 100
        c.create_rectangle(sx, sy, sx+1, sy+1, fill="#ffffff", outline="")

    # Moon
    c.create_oval(280, 25, 315, 60, fill="#f4f1de", outline="")
    c.create_oval(290, 22, 325, 57, fill="#1a1c2e", outline="")

    # Distant Mountains (slow parallax)
    mp = (t * 15) % w
    for i in range(-1, 2):
        ox = i * w - mp
        c.create_polygon(ox, 130, ox+120, 80, ox+240, 130, ox+360, 70, ox+480, 130, fill="#2a2e45", outline="")

    # Closer Hills (medium parallax)
    hp = (t * 45) % w
    for i in range(-1, 2):
        ox = i * w - hp
        c.create_polygon(ox, 130, ox+90, 95, ox+180, 130, ox+270, 100, ox+360, 130, fill="#3d4463", outline="")

    # Ground
    c.create_rectangle(0, 130, w, h, fill="#0d0e15", outline="")
    c.create_line(0, 130, w, 130, fill="#6c757d", width=2)

    # Ground rush lines
    gp = (t * 180) % w
    for i in range(8):
        gx = (i * 50 - gp) % w
        c.create_line(gx, 132, gx + 25, 132, fill="#252836", width=1)

    # Cat parameters
    cx, cy = 110, 130
    bob = int(abs(math.sin(p * 2)) * 4)
    cat_y = cy - 35 - bob

    # Dust particles at paws
    for i in range(3):
        dt = (t * 10 + i * 2) % 3
        dx = cx - 15 - dt * 10
        dy = 130 - dt * 4
        c.create_oval(dx, dy, dx+3, dy+3, fill="#6c757d", outline="")

    # Tail (flowing behind)
    tw1 = math.sin(p) * 15
    tw2 = math.cos(p) * 25
    c.create_line(cx - 20, cat_y, cx - 40, cat_y - 10 + tw1, cx - 55, cat_y - 25 + tw2, fill="#0d0e15", width=3, smooth=True)

    # Body (stretch and squash)
    stretch = math.sin(p * 2) * 4
    c.create_oval(cx - 22, cat_y - 14, cx + 22 + stretch, cat_y + 12, fill="#0d0e15", outline="")

    # Head
    hx = cx + 22 + stretch / 2
    hy = cat_y - 12
    c.create_oval(hx - 8, hy - 10, hx + 10, hy + 8, fill="#0d0e15", outline="")
    # Ears
    c.create_polygon(hx - 4, hy - 10, hx - 8, hy - 20, hx, hy - 10, fill="#0d0e15", outline="")
    c.create_polygon(hx + 4, hy - 10, hx + 8, hy - 19, hx + 9, hy - 9, fill="#0d0e15", outline="")

    # Legs (4 animated limbs using cycle offsets)
    leg_data = [
        (-12, 0.0),  # Back leg 1
        (-6,  math.pi), # Back leg 2
        (8,   math.pi * 0.5), # Front leg 1
        (14,  math.pi * 1.5)  # Front leg 2
    ]
    
    for lx_off, phase_offset in leg_data:
        lp = p + phase_offset
        knee_x = cx + lx_off + math.sin(lp) * 8
        knee_y = cat_y + 12 + abs(math.cos(lp)) * 12
        paw_x = cx + lx_off + math.sin(lp) * 14
        paw_y = 130
        
        # Upper leg
        c.create_line(cx + lx_off, cat_y + 6, knee_x, knee_y, fill="#0d0e15", width=3)
        # Lower leg
        c.create_line(knee_x, knee_y, paw_x, paw_y, fill="#0d0e15", width=2)
