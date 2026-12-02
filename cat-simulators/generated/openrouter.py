def draw(c, t):
    # Canvas 360x200; simulate a sunset savanna with layered hills and a running cat side view
    # Palette: dusk oranges/purples, dark silhouette cat, contrasting ground line
    # Continuous 6s loop; cyclic hills move left; cat runs in place left third; dust puffs at feet
    # Cat silhouette with head (ears), tail, 4 legs animated running gait with gather/stretch and dust

    W, H = 360, 200
    c.delete("all")
    # Cycle factor 0..1 over 6s
    f = (t % 6) / 6  
    # Background gradient sky (draw layered rects top to bottom)
    # From deep purple to orange:
    skycols = ["#3a2453", "#5c3a7d", "#8659b4", "#da7a3f", "#e97e22"]
    for i, col in enumerate(skycols):
        y0 = i * H // len(skycols)
        y1 = (i+1) * H // len(skycols)
        c.create_rectangle(0, y0, W, y1, fill=col, outline=col)

    # Layered hills: three layers, silhouettes dark purple shades
    # Hills shift left continuously to simulate parallax
    hill_speeds = [20, 40, 70]  # px per 6s loop
    hill_colors = ["#2f1f42", "#231633", "#1a0f27"]
    hill_heights = [100, 80, 50]
    hill_bases = [160, 170, 185]

    for i in range(3):
        speed = hill_speeds[i]/6
        offset = (f * speed * 6) % 120  # repeat pattern every 120 px
        base = hill_bases[i]
        h = hill_heights[i]
        # draw hills as a polygon with repeated arcs and dips
        points = []
        x = -offset
        while x < W + 40:
            points.append((x, base))
            points.append((x + 30, base - h))
            points.append((x + 60, base))
            x += 60
        # close polygon at ground bottom right and left
        pts = []
        for px, py in points:
            pts.append(px)
            pts.append(py)
        # add points at bottom corners
        pts += [W, H, 0, H]
        c.create_polygon(pts, fill=hill_colors[i], outline=hill_colors[i])

    # Ground line contrasting:
    c.create_rectangle(0, 190, W, 200, fill="#b35e1a", outline="#b35e1a")  # warm brown-orange ground

    # Cat running left third, fixed x ~ 80, y ~ ground line - silhouette height (~45)
    cat_x = 80
    cat_y = 190  # ground line
    # Cat dimensions approx width 60, height 45 silhouette
    # Cycle 6s gait: leg phases for 4 legs, sine wave 0..1 stretch/gather
    phase = (t * math.pi * 2) / 1.5  # 1.5s gait cycle (4 cycles in 6s)
    # Leg animation: front-left and rear-right in phase; front-right and rear-left opposite phase
    def leg_pos(p):
        # p=0 stretch, 1 gather
        stretch = 6
        ground_y = cat_y
        up = 22
        # foot x offset relative to base
        return ground_y - (math.sin(p) * up + 10)  # foot y bounces with sine, offset

    # silhouette cat components:
    black = "#111111"

    # Body: ellipse approx 52x28 at (cat_x+20, cat_y-40)
    c.create_oval(cat_x+10, cat_y-57, cat_x+50, cat_y-29, fill=black, outline=black)

    # Head: circle (18) at front (cat_x-10, cat_y-50), with ears as triangles
    c.create_oval(cat_x-19, cat_y-61, cat_x-1, cat_y-43, fill=black, outline=black)
    # Ears: two black triangles on head top corners
    c.create_polygon(cat_x-18, cat_y-61, cat_x-14, cat_y-73, cat_x-10, cat_y-61, fill=black, outline=black)
    c.create_polygon(cat_x-8, cat_y-61, cat_x-5, cat_y-73, cat_x-1, cat_y-61, fill=black, outline=black)

    # Tail: segmented rectangle shape, waving upward behind body
    # Tail base pos:
    tail_base_x = cat_x + 55
    tail_base_y = cat_y - 48
    tail_length = 40
    # Tail wag amplitude by sin(phase*2 + offset)
    wag = math.sin(phase * 2 + math.pi/2) * 10  # px lateral swing
    tail_points = [
        tail_base_x, tail_base_y,
        tail_base_x + 10 + wag, tail_base_y - 8,
        tail_base_x + 12 + wag, tail_base_y - 5,
        tail_base_x + 3, tail_base_y + 3
    ]
    c.create_polygon(tail_points, fill=black, outline=black)

    # Legs: four rectangles or slim polygons animated with gait phase, foot dust puffs:
    # Legs relative to cat_x:
    leg_xs = [cat_x + 5, cat_x + 25, cat_x + 38, cat_x + 55]  # front left, front right, rear left, rear right
    # Phases for legs
    leg_phases = [phase, phase + math.pi, phase + math.pi, phase]

    foot_y = cat_y - 4
    foot_y_up = cat_y - 18

    # Gather/stretch factor (0..1) from sin(phase):
    # For smooth cyclic leg y oscillation (foot lift):
    for i in range(4):
        p = leg_phases[i]
        # foot height varies 0..14 px up sync with gait
        foot_up_amt = 14 * (0.5 + 0.5 * math.sin(p))
        foot_base_y = cat_y - 6
        # leg top y adjust for gather/stretch (shorten length)
        leg_top_y = cat_y - 37 + 7 * math.cos(p)
        leg_x = leg_xs[i]
        # Draw leg shafts black thin rectangles (9 x height ~30)
        # Use create_polygon for angled leg:
        # foot pos: (leg_x, foot_base_y - foot_up_amt)
        fx = leg_x
        fy = foot_base_y - foot_up_amt
        top_x = leg_x + 5 * math.cos(p)
        top_y = leg_top_y

        # leg polygon 5 px width:
        leg_w = 5
        # Calculate polygon points as quadrilateral:
        # bottom left, bottom right, top right, top left
        points = [
            fx - leg_w/2, fy,
            fx + leg_w/2, fy,
            top_x + leg_w/2, top_y,
            top_x - leg_w/2, top_y
        ]
        c.create_polygon(points, fill=black, outline=black)

        # Dust puff circle or ellipse under foot with opacity (simulate puffs)
        # Use create_oval with fill lighter brown; puff radius 4; alpha by abs(sin(p)) intensity
        intensity = max(0, math.sin(p))  # 0..1; no negative
        if intensity > 0.05:
            puff_color = "#c98c4d"
            # Opacity simulated by lighter color or smaller -> we keep fixed color (Tk doesn't support alpha)
            # We scale radius by intensity
            r = 4 * intensity
            c.create_oval(fx - r, fy + 2 - r/2, fx + r, fy + 2 + r/2, fill=puff_color, outline="")

    # Eyes detail: one small white oval on head to mark readable head
    eye_x = cat_x - 13
    eye_y = cat_y - 54
    c.create_oval(eye_x, eye_y, eye_x + 4, eye_y + 3, fill="#eee", outline="")
