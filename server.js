const http = require("http");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { STARTER_PROJECTS, createBlankProjectTemplate } = require("./starter-projects");

// 1. Load .env configuration
function loadEnv(envPath) {
  const config = {};
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      config[key] = val;
      if (!process.env[key]) process.env[key] = val;
    }
  }
  return config;
}

const ENV_PATH = path.join(__dirname, ".env");
loadEnv(ENV_PATH);

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || "";
const DEEPSEEK_BASE_URL = (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
const DEFAULT_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-flash";
const PORT = Number(process.env.PORT || 3000);

const PROJECTS_DIR = path.join(__dirname, "projects");
const PUBLIC_DIR = path.join(__dirname, "public");

// Ensure projects directory and starter projects exist
function initProjects() {
  if (!fs.existsSync(PROJECTS_DIR)) {
    fs.mkdirSync(PROJECTS_DIR, { recursive: true });
  }
  for (const starter of STARTER_PROJECTS) {
    const projFile = path.join(PROJECTS_DIR, `${starter.id}.json`);
    if (!fs.existsSync(projFile)) {
      const now = new Date().toISOString();
      const data = {
        id: starter.id,
        name: starter.name,
        genre: starter.genre,
        description: starter.description,
        createdAt: now,
        updatedAt: now,
        architecture: starter.architecture,
        files: starter.files,
        history: []
      };
      fs.writeFileSync(projFile, JSON.stringify(data, null, 2), "utf8");
    }
  }
}

initProjects();

function listProjects() {
  const entries = fs.readdirSync(PROJECTS_DIR).filter((f) => f.endsWith(".json"));
  const projects = [];
  for (const file of entries) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, file), "utf8"));
      projects.push({
        id: raw.id,
        name: raw.name,
        genre: raw.genre || "2D Game",
        description: raw.description || "",
        updatedAt: raw.updatedAt,
        fileCount: Object.keys(raw.files || {}).length
      });
    } catch (e) {
      // skip malformed project
    }
  }
  return projects.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

function getProject(id) {
  const safeId = String(id).replace(/[^a-zA-Z0-9_-]/g, "");
  const projFile = path.join(PROJECTS_DIR, `${safeId}.json`);
  if (!fs.existsSync(projFile)) return null;
  return JSON.parse(fs.readFileSync(projFile, "utf8"));
}

function saveProject(project) {
  const safeId = String(project.id).replace(/[^a-zA-Z0-9_-]/g, "");
  project.updatedAt = new Date().toISOString();
  const projFile = path.join(PROJECTS_DIR, `${safeId}.json`);
  fs.writeFileSync(projFile, JSON.stringify(project, null, 2), "utf8");
  return project;
}

// Validate JavaScript files & HTML references in a project
function validateProjectFiles(project) {
  const issues = [];
  const files = project.files || {};

  if (!files["index.html"]) {
    issues.push({
      file: "index.html",
      type: "missing_entry",
      message: "Missing index.html entry file in project."
    });
  } else {
    const html = files["index.html"];
    const scriptRefs = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]);
    for (const ref of scriptRefs) {
      if (!ref.startsWith("http://") && !ref.startsWith("https://") && !ref.startsWith("//")) {
        const cleanRef = ref.replace(/^\.\//, "");
        if (!files[cleanRef]) {
          issues.push({
            file: "index.html",
            type: "missing_script",
            message: `index.html references <script src="${ref}">, but "${cleanRef}" does not exist in project files.`
          });
        }
      }
    }
  }

  for (const [filePath, content] of Object.entries(files)) {
    if (filePath.endsWith(".js")) {
      try {
        new vm.Script(content, { filename: filePath });
      } catch (err) {
        const stackLines = String(err.stack || err.message).split("\n");
        issues.push({
          file: filePath,
          type: "syntax_error",
          message: err.message,
          detail: stackLines.slice(0, 4).join("\n")
        });
      }
    }
  }

  return {
    valid: issues.length === 0,
    checkedFiles: Object.keys(files),
    issues
  };
}

// Agent Tool Definitions for DeepSeek API
const AGENT_TOOLS = [
  {
    type: "function",
    function: {
      name: "plan_game_architecture",
      description:
        "Create or update the 2D game design and technical architecture blueprint before writing or expanding code.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Title of the 2D game" },
          genre: { type: "string", description: "2D genre (e.g. Platformer, Space Shooter, Roguelike, Dungeon RPG)" },
          resolution: { type: "string", description: "Canvas resolution, e.g. 900x540" },
          controls: {
            type: "array",
            items: { type: "string" },
            description: "List of player controls (Keyboard/Mouse)"
          },
          core_loop: { type: "string", description: "Core gameplay loop, win/loss conditions, and progression" },
          entities: {
            type: "array",
            items: { type: "string" },
            description: "List of key game entities/classes (e.g. Player, Boss, Particle, Projectile, LevelMap)"
          },
          files_plan: {
            type: "array",
            items: {
              type: "object",
              properties: {
                path: { type: "string" },
                responsibility: { type: "string" }
              },
              required: ["path", "responsibility"]
            },
            description: "Files in the project and what each file handles"
          }
        },
        required: ["title", "genre", "controls", "core_loop", "entities", "files_plan"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description: "List all files currently in the 2D game project workspace with line counts and sizes.",
      parameters: {
        type: "object",
        properties: {}
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read the full contents of a file in the project workspace with line numbers.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative file path, e.g. game.js or index.html" }
        },
        required: ["path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Create or overwrite a file in the 2D game project workspace. Automatically validates JavaScript syntax if writing a .js file.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "File path, e.g. index.html, style.css, audio.js, entities.js, game.js" },
          content: { type: "string", description: "Complete source code content for the file" },
          summary: { type: "string", description: "Short summary of what was implemented in this file" }
        },
        required: ["path", "content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description:
        "Replace an exact target code snippet in an existing file with a new replacement snippet. Ideal for adding features, tweaking physics, or fixing bugs without rewriting the entire file.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "File path to edit, e.g. game.js" },
          target: { type: "string", description: "Exact existing code block to find and replace" },
          replacement: { type: "string", description: "New replacement code block" },
          summary: { type: "string", description: "Short summary of this code modification" }
        },
        required: ["path", "target", "replacement"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "generate_svg_sprite",
      description:
        "Create a custom 2D vector/pixel-art SVG sprite asset file in the project (e.g. assets/hero.svg or assets/boss.svg).",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "File path ending in .svg, e.g. assets/spaceship.svg" },
          width: { type: "number", description: "SVG viewBox width, e.g. 64" },
          height: { type: "number", description: "SVG viewBox height, e.g. 64" },
          svg_body: {
            type: "string",
            description: "Inner SVG elements (<rect>, <path>, <circle>, <polygon>, etc.)"
          },
          description: { type: "string", description: "What sprite this represents" }
        },
        required: ["path", "width", "height", "svg_body"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "validate_project",
      description:
        "Run automated syntax and asset reference validation across all HTML and JS files in the 2D game project. Always call this before finishing your work.",
      parameters: {
        type: "object",
        properties: {}
      }
    }
  }
];

function executeAgentTool(project, toolName, args, sendEvent) {
  if (!project.files) project.files = {};

  switch (toolName) {
    case "plan_game_architecture": {
      project.architecture = {
        title: args.title || project.name,
        genre: args.genre || project.genre || "2D Game",
        resolution: args.resolution || "900x540",
        controls: Array.isArray(args.controls) ? args.controls : [],
        core_loop: args.core_loop || "",
        entities: Array.isArray(args.entities) ? args.entities : [],
        files_plan: Array.isArray(args.files_plan) ? args.files_plan : []
      };
      if (args.title) project.name = args.title;
      if (args.genre) project.genre = args.genre;
      saveProject(project);
      sendEvent("architecture_updated", { architecture: project.architecture, projectName: project.name });
      return {
        status: "ok",
        message: `Architecture plan saved for "${project.architecture.title}". Ready to implement files.`
      };
    }

    case "list_files": {
      const list = Object.entries(project.files).map(([filePath, content]) => ({
        path: filePath,
        bytes: Buffer.byteLength(content, "utf8"),
        lines: content.split(/\r?\n/).length
      }));
      return { files: list };
    }

    case "read_file": {
      const cleanPath = String(args.path || "").replace(/^\/+/, "");
      if (!(cleanPath in project.files)) {
        return {
          status: "error",
          message: `File "${cleanPath}" not found. Available files: ${Object.keys(project.files).join(", ")}`
        };
      }
      const lines = project.files[cleanPath].split(/\r?\n/);
      const numbered = lines.map((line, i) => `${i + 1}: ${line}`).join("\n");
      return {
        status: "ok",
        path: cleanPath,
        totalLines: lines.length,
        content: numbered
      };
    }

    case "write_file": {
      const cleanPath = String(args.path || "").replace(/^\/+/, "");
      const content = String(args.content || "");
      project.files[cleanPath] = content;
      saveProject(project);

      let syntaxCheck = "ok";
      let syntaxError = null;
      if (cleanPath.endsWith(".js")) {
        try {
          new vm.Script(content, { filename: cleanPath });
        } catch (err) {
          syntaxCheck = "syntax_error";
          syntaxError = String(err.stack || err.message)
            .split("\n")
            .slice(0, 4)
            .join("\n");
        }
      }

      sendEvent("file_updated", {
        path: cleanPath,
        content,
        summary: args.summary || `Wrote ${cleanPath}`,
        lines: content.split(/\r?\n/).length,
        syntaxCheck,
        syntaxError
      });

      if (syntaxError) {
        return {
          status: "warning_syntax_error",
          path: cleanPath,
          message: `File "${cleanPath}" was saved, MUST FIX JavaScript syntax error:\n${syntaxError}`
        };
      }

      return {
        status: "ok",
        path: cleanPath,
        lines: content.split(/\r?\n/).length,
        message: `File "${cleanPath}" written and syntax verified.`
      };
    }

    case "edit_file": {
      const cleanPath = String(args.path || "").replace(/^\/+/, "");
      if (!(cleanPath in project.files)) {
        return {
          status: "error",
          message: `File "${cleanPath}" does not exist. Use write_file to create it.`
        };
      }
      const current = project.files[cleanPath];
      const target = String(args.target || "");
      const replacement = String(args.replacement || "");

      if (!target || !current.includes(target)) {
        const normCurrent = current.replace(/\r\n/g, "\n");
        const normTarget = target.replace(/\r\n/g, "\n");
        if (!normTarget || !normCurrent.includes(normTarget)) {
          return {
            status: "error",
            message: `Target block not found in "${cleanPath}". Call read_file("${cleanPath}") first or use write_file.`
          };
        }
        project.files[cleanPath] = normCurrent.replace(normTarget, replacement);
      } else {
        project.files[cleanPath] = current.replace(target, replacement);
      }

      saveProject(project);

      let syntaxCheck = "ok";
      let syntaxError = null;
      if (cleanPath.endsWith(".js")) {
        try {
          new vm.Script(project.files[cleanPath], { filename: cleanPath });
        } catch (err) {
          syntaxCheck = "syntax_error";
          syntaxError = String(err.stack || err.message)
            .split("\n")
            .slice(0, 4)
            .join("\n");
        }
      }

      sendEvent("file_updated", {
        path: cleanPath,
        content: project.files[cleanPath],
        summary: args.summary || `Edited ${cleanPath}`,
        lines: project.files[cleanPath].split(/\r?\n/).length,
        syntaxCheck,
        syntaxError
      });

      if (syntaxError) {
        return {
          status: "warning_syntax_error",
          path: cleanPath,
          message: `Edited "${cleanPath}", but introduced a JS syntax error that MUST be fixed:\n${syntaxError}`
        };
      }

      return {
        status: "ok",
        path: cleanPath,
        lines: project.files[cleanPath].split(/\r?\n/).length,
        message: `Successfully patched "${cleanPath}" and verified syntax.`
      };
    }

    case "generate_svg_sprite": {
      const cleanPath = String(args.path || "assets/sprite.svg").replace(/^\/+/, "");
      const w = Number(args.width || 64);
      const h = Number(args.height || 64);
      const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">\n${args.svg_body || ""}\n</svg>`;
      project.files[cleanPath] = svgContent;
      saveProject(project);
      sendEvent("file_updated", {
        path: cleanPath,
        content: svgContent,
        summary: args.description || `Generated SVG sprite ${cleanPath}`,
        lines: svgContent.split(/\r?\n/).length,
        syntaxCheck: "ok"
      });
      return {
        status: "ok",
        path: cleanPath,
        message: `Generated SVG sprite at "${cleanPath}".`
      };
    }

    case "validate_project": {
      const report = validateProjectFiles(project);
      sendEvent("validation_report", report);
      return report;
    }

    default:
      return { status: "error", message: `Unknown tool: ${toolName}` };
  }
}

// Stream a single completion turn from DeepSeek API
async function streamDeepSeekTurn({ model, messages, tools, agentRole, agentName, sendEvent, signal }) {
  const url = `${DEEPSEEK_BASE_URL}/chat/completions`;
  const body = {
    model: model || DEFAULT_MODEL,
    messages,
    stream: true
  };
  if (tools && tools.length > 0) {
    body.tools = tools;
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body),
    signal
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`DeepSeek API Error (${response.status}): ${errText}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  let content = "";
  let reasoningContent = "";
  const toolCallsMap = new Map();
  let usage = null;
  let lastProgressSentAt = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") continue;

      let chunk;
      try {
        chunk = JSON.parse(dataStr);
      } catch {
        continue;
      }

      if (chunk.usage) {
        usage = chunk.usage;
      }

      const choice = chunk.choices && chunk.choices[0];
      if (!choice || !choice.delta) continue;
      const delta = choice.delta;

      if (typeof delta.reasoning_content === "string" && delta.reasoning_content.length > 0) {
        reasoningContent += delta.reasoning_content;
        sendEvent("reasoning_delta", {
          agentRole,
          agentName,
          delta: delta.reasoning_content
        });
      }

      if (typeof delta.content === "string" && delta.content.length > 0) {
        content += delta.content;
        sendEvent("content_delta", {
          agentRole,
          agentName,
          delta: delta.content
        });
      }

      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0;
          if (!toolCallsMap.has(idx)) {
            toolCallsMap.set(idx, {
              id: tc.id || `call_${idx}_${Date.now()}`,
              type: "function",
              function: {
                name: (tc.function && tc.function.name) || "",
                arguments: ""
              }
            });
            if (tc.function && tc.function.name) {
              sendEvent("tool_call_start", {
                agentRole,
                agentName,
                toolCallId: tc.id || `call_${idx}`,
                toolName: tc.function.name
              });
            }
          }
          const entry = toolCallsMap.get(idx);
          if (tc.id) entry.id = tc.id;
          if (tc.function) {
            if (tc.function.name) entry.function.name = tc.function.name;
            if (typeof tc.function.arguments === "string") {
              entry.function.arguments += tc.function.arguments;
              const now = Date.now();
              if (now - lastProgressSentAt > 250) {
                lastProgressSentAt = now;
                sendEvent("tool_call_progress", {
                  agentRole,
                  agentName,
                  toolCallId: entry.id,
                  toolName: entry.function.name,
                  charsStreamed: entry.function.arguments.length
                });
              }
            }
          }
        }
      }
    }
  }

  const toolCalls = Array.from(toolCallsMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, val]) => val);

  return {
    content,
    reasoning_content: reasoningContent,
    tool_calls: toolCalls,
    usage
  };
}

// Build system prompt for the 2D Game Coding Agents with strict hardware-performance rules
function buildSystemPrompt(role, project) {
  const fileSummary = Object.entries(project.files || {})
    .map(([p, c]) => `- ${p} (${c.split(/\r?\n/).length} lines)`)
    .join("\n");

  const baseRules = `You are an elite 2D Game Coding Agent powered by DeepSeek, operating inside the "DeepSeek 2D Game Coding Studio".
Current Project: "${project.name}" (Genre: ${project.genre || "2D Game"})
Existing Project Files:
${fileSummary || "(none)"}

CRITICAL 2D GAME ENGINEERING & HARDWARE PERFORMANCE STANDARDS:
1. Pure HTML5 Canvas 2D + Vanilla JavaScript + WebAudio API:
   - Never rely on external images or external audio URLs.
   - Use \`const ctx = canvas.getContext('2d', { alpha: false });\` for hardware-accelerated opaque canvas rendering.
   - Synthesize sound effects procedurally using the WebAudio API (AudioContext + OscillatorNode + GainNode).
2. STRICT ZERO-LAG GPU/CPU OPTIMIZATION RULES (MANDATORY):
   - NEVER use \`ctx.shadowBlur\` inside 60 FPS draw loops (entity loops, bullets, particles, grids, or HUD text). \`shadowBlur\` triggers expensive software Gaussian blur passes. Instead, create glow effects using a fast translucent outer shape (\`rgba(...)\` fill or stroke).
   - NEVER use CSS \`filter: blur(...)\` or \`mix-blend-mode\` overlays on or around the \`<canvas>\`.
   - Avoid calling \`createRadialGradient\` or \`createLinearGradient\` every frame inside entity loops.
   - Always batch grid lines into a SINGLE \`ctx.beginPath()\` and a SINGLE \`ctx.stroke()\` call.
   - Cap active particles (e.g. max 60) and skip rendering when \`document.hidden\` is true.
3. Smooth 60 FPS Game Loop & Responsive Controls:
   - Clamp delta time: \`const dt = Math.min((now - lastTime) / 1000, 0.05);\`
   - Standardize canvas resolution to \`width="900" height="540"\`.
   - Call \`e.preventDefault()\` on ArrowUp, ArrowDown, ArrowLeft, ArrowRight, and Space keydown events.
   - Support WASD and Arrow Keys (plus Mouse where appropriate), and include [R] to Restart and [P] to Pause.
4. Self-Verification & Multi-File Global Scope Rule:
   - In browser JavaScript, top-level \`const Foo = ...\` or \`let Foo = ...\` in one \`<script>\` file does NOT attach to \`window.Foo\`. Always explicitly assign \`window.Foo = Foo;\` at the bottom of module files and check \`typeof Foo !== 'undefined'\`.
   - Always call \`validate_project\` after writing or editing files to verify zero JavaScript syntax errors or missing script references.`;

  if (role === "architect") {
    return `${baseRules}

YOUR ROLE: Lead 2D Game Architect Agent.
- Inspect existing files if needed using \`list_files\` or \`read_file\`.
- Design a complete, high-FPS 2D game architecture and call \`plan_game_architecture\`.
- Keep your text summary concise (3-5 bullet points) so the Engine Coder Agent can immediately implement the code.`;
  }

  if (role === "qa") {
    return `${baseRules}

YOUR ROLE: 2D Game QA & Polish Debugger Agent.
- Call \`validate_project\` to check all JavaScript files for syntax errors and HTML script reference issues.
- If there are any syntax errors, missing variables, or bugs, fix them immediately with \`edit_file\` or \`write_file\`, then re-run \`validate_project\`.
- Summarize the verified game controls and features for the player.`;
  }

  return `${baseRules}

YOUR ROLE: Autonomous 2D Game Engine & Gameplay Coding Agent.
- Use \`plan_game_architecture\`, \`read_file\`, \`write_file\`, \`edit_file\`, \`generate_svg_sprite\`, and \`validate_project\` to build or upgrade the 2D game requested by the user.
- Keep your code clean, modular, and concise so every file in your plan is completely written and wired up.
- Always finish by calling \`validate_project\` to guarantee the game runs with zero syntax errors.`;
}

// Run a single agent loop
async function runSingleAgentLoop({
  agentRole,
  agentName,
  model,
  project,
  userPrompt,
  extraContext,
  maxSteps = 12,
  sendEvent,
  signal
}) {
  sendEvent("agent_phase_start", {
    agentRole,
    agentName,
    model
  });

  const messages = [
    {
      role: "system",
      content: buildSystemPrompt(agentRole, project)
    }
  ];

  const recentHistory = (project.history || []).slice(-4);
  for (const h of recentHistory) {
    if (h.role === "user" || h.role === "assistant") {
      messages.push({ role: h.role, content: String(h.content || "").slice(0, 1500) });
    }
  }

  const fullUserPrompt = extraContext ? `${userPrompt}\n\n${extraContext}` : userPrompt;
  messages.push({ role: "user", content: fullUserPrompt });

  let finalContent = "";
  let totalTokens = 0;

  for (let step = 1; step <= maxSteps; step++) {
    sendEvent("agent_step", { agentRole, agentName, step, maxSteps });

    const turnResult = await streamDeepSeekTurn({
      model,
      messages,
      tools: AGENT_TOOLS,
      agentRole,
      agentName,
      sendEvent,
      signal
    });

    if (turnResult.usage && turnResult.usage.total_tokens) {
      totalTokens += turnResult.usage.total_tokens;
    }

    if (turnResult.content) {
      finalContent = turnResult.content;
    }

    if (!turnResult.tool_calls || turnResult.tool_calls.length === 0) {
      break;
    }

    messages.push({
      role: "assistant",
      content: turnResult.content || "",
      reasoning_content: turnResult.reasoning_content || "",
      tool_calls: turnResult.tool_calls
    });

    for (const tc of turnResult.tool_calls) {
      const toolName = tc.function.name;
      let parsedArgs = {};
      try {
        parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch (err) {
        parsedArgs = { _raw: tc.function.arguments, _parseError: err.message };
      }

      sendEvent("tool_execution_start", {
        agentRole,
        agentName,
        toolCallId: tc.id,
        toolName,
        args: {
          ...parsedArgs,
          content: parsedArgs.content ? `(${parsedArgs.content.length} chars)` : undefined
        }
      });

      let result;
      if (parsedArgs._parseError) {
        result = {
          status: "error",
          message: `Invalid JSON arguments passed to ${toolName}: ${parsedArgs._parseError}`
        };
      } else {
        result = executeAgentTool(project, toolName, parsedArgs, sendEvent);
      }

      sendEvent("tool_execution_done", {
        agentRole,
        agentName,
        toolCallId: tc.id,
        toolName,
        result
      });

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(result)
      });
    }
  }

  sendEvent("agent_phase_done", {
    agentRole,
    agentName,
    totalTokens
  });

  return finalContent;
}

// Lightweight telemetry & runtime error interceptor injected into preview index.html
function injectPreviewTelemetryBridge(html, projectId) {
  const bridgeScript = `
<script>
(function() {
  let msgCount = 0;
  setInterval(function() { msgCount = 0; }, 1000);

  function post(type, payload) {
    if (type === 'console' && ++msgCount > 15) return;
    try {
      window.parent.postMessage({ source: 'deepseek-2d-preview', projectId: ${JSON.stringify(projectId)}, type: type, payload: payload }, '*');
    } catch (e) {}
  }

  window.addEventListener('error', function(e) {
    post('runtime_error', {
      message: e.message || 'Runtime Error',
      filename: e.filename ? e.filename.split('/').pop() : 'game.js',
      lineno: e.lineno || 0,
      colno: e.colno || 0,
      stack: e.error && e.error.stack ? String(e.error.stack).slice(0, 600) : ''
    });
  });

  window.addEventListener('unhandledrejection', function(e) {
    post('runtime_error', {
      message: 'Unhandled Promise Rejection: ' + (e.reason && e.reason.message ? e.reason.message : String(e.reason)),
      filename: 'game.js',
      lineno: 0
    });
  });

  const origLog = console.log;
  const origWarn = console.warn;
  const origErr = console.error;
  console.log = function(...args) {
    origLog.apply(console, args);
    post('console', { level: 'log', text: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') });
  };
  console.warn = function(...args) {
    origWarn.apply(console, args);
    post('console', { level: 'warn', text: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') });
  };
  console.error = function(...args) {
    origErr.apply(console, args);
    post('console', { level: 'error', text: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') });
  };

  let frames = 0;
  let lastFpsTime = performance.now();
  function trackFps(now) {
    if (!document.hidden) {
      frames++;
      if (now - lastFpsTime >= 1500) {
        const fps = Math.min(60, Math.round((frames * 1000) / (now - lastFpsTime)));
        post('fps', { fps: fps });
        frames = 0;
        lastFpsTime = now;
      }
    }
    requestAnimationFrame(trackFps);
  }
  requestAnimationFrame(trackFps);
})();
</script>`;

  if (html.includes("</head>")) {
    return html.replace("</head>", `${bridgeScript}\n</head>`);
  }
  return bridgeScript + "\n" + html;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 10 * 1024 * 1024) {
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = parsedUrl.pathname;

  if (req.method === "GET" && pathname === "/api/config") {
    const maskedKey = DEEPSEEK_API_KEY
      ? `${DEEPSEEK_API_KEY.slice(0, 7)}...${DEEPSEEK_API_KEY.slice(-4)}`
      : "NOT_SET";

    let remoteModels = [
      { id: "deepseek-flash", name: "DeepSeek-V4.1-Flash" },
      { id: "deepseek-v4-pro", name: "DeepSeek-V4-Pro" }
    ];

    try {
      const mRes = await fetch(`${DEEPSEEK_BASE_URL}/models`, {
        headers: { Authorization: `Bearer ${DEEPSEEK_API_KEY}` }
      });
      if (mRes.ok) {
        const mJson = await mRes.json();
        if (Array.isArray(mJson.data) && mJson.data.length > 0) {
          remoteModels = mJson.data.map((m) => ({
            id: m.id,
            name: m.name || m.id,
            context_window: m.context_window
          }));
        }
      }
    } catch {
      // fallback to default list
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        connected: Boolean(DEEPSEEK_API_KEY),
        maskedApiKey: maskedKey,
        baseUrl: DEEPSEEK_BASE_URL,
        defaultModel: DEFAULT_MODEL,
        models: remoteModels
      })
    );
    return;
  }

  if (req.method === "GET" && pathname === "/api/projects") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ projects: listProjects() }));
    return;
  }

  if (req.method === "POST" && pathname === "/api/projects") {
    try {
      const body = await readJsonBody(req);
      const name = String(body.name || "Untitled 2D Game").trim();
      const genre = String(body.genre || "2D Arcade Game").trim();
      const slug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 28) || "game";
      const id = `${slug}-${Date.now().toString(36)}`;
      const tpl = createBlankProjectTemplate(name, genre);
      const now = new Date().toISOString();
      const project = {
        id,
        name: tpl.name,
        genre: tpl.genre,
        description: tpl.description,
        createdAt: now,
        updatedAt: now,
        architecture: tpl.architecture,
        files: tpl.files,
        history: []
      };
      saveProject(project);
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ project }));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  const projMatch = pathname.match(/^\/api\/projects\/([a-zA-Z0-9_-]+)$/);
  if (projMatch) {
    const projectId = projMatch[1];
    const project = getProject(projectId);
    if (!project) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Project not found" }));
      return;
    }

    if (req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ project, validation: validateProjectFiles(project) }));
      return;
    }

    if (req.method === "PUT") {
      try {
        const body = await readJsonBody(req);
        if (body.files && typeof body.files === "object") {
          project.files = { ...project.files, ...body.files };
        }
        if (body.deleteFile && project.files[body.deleteFile]) {
          delete project.files[body.deleteFile];
        }
        if (body.name) project.name = body.name;
        saveProject(project);
        const validation = validateProjectFiles(project);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ project, validation }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (req.method === "DELETE") {
      const projFile = path.join(PROJECTS_DIR, `${projectId}.json`);
      if (fs.existsSync(projFile)) fs.unlinkSync(projFile);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ deleted: projectId }));
      return;
    }
  }

  const previewMatch = pathname.match(/^\/api\/preview\/([a-zA-Z0-9_-]+)(?:\/(.*))?$/);
  if (req.method === "GET" && previewMatch) {
    const projectId = previewMatch[1];
    const filePath = previewMatch[2] || "index.html";
    const project = getProject(projectId);
    if (!project || !project.files) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Project not found");
      return;
    }

    const content = project.files[filePath];
    if (typeof content !== "string") {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end(`File "${filePath}" not found in project "${projectId}"`);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || "text/plain; charset=utf-8";
    res.writeHead(200, {
      "Content-Type": mime,
      "Cache-Control": "no-store, no-cache, must-revalidate"
    });

    if (filePath === "index.html") {
      res.end(injectPreviewTelemetryBridge(content, projectId));
    } else {
      res.end(content);
    }
    return;
  }

  if (req.method === "POST" && pathname === "/api/agent/run") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: err.message }));
      return;
    }

    const projectId = body.projectId;
    const prompt = String(body.prompt || "").trim();
    const mode = body.mode || "coder";
    const model = body.model || DEFAULT_MODEL;

    const project = getProject(projectId);
    if (!project) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Project not found" }));
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive"
    });

    const abortController = new AbortController();
    req.on("close", () => {
      abortController.abort();
    });

    function sendEvent(event, data) {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }

    try {
      if (!project.history) project.history = [];
      project.history.push({
        role: "user",
        content: prompt,
        timestamp: new Date().toISOString()
      });
      saveProject(project);

      sendEvent("run_started", {
        projectId,
        mode,
        model
      });

      let finalSummary = "";

      if (mode === "team") {
        const archSummary = await runSingleAgentLoop({
          agentRole: "architect",
          agentName: "Game Architect Agent",
          model,
          project,
          userPrompt: prompt,
          maxSteps: 4,
          sendEvent,
          signal: abortController.signal
        });

        const coderSummary = await runSingleAgentLoop({
          agentRole: "coder",
          agentName: "2D Engine & Gameplay Coder",
          model,
          project,
          userPrompt: prompt,
          extraContext: `The Game Architect Agent produced this blueprint:\n${JSON.stringify(
            project.architecture,
            null,
            2
          )}\nArchitect Notes: ${archSummary}\nNow write/update all required game files and validate syntax.`,
          maxSteps: 12,
          sendEvent,
          signal: abortController.signal
        });

        const qaSummary = await runSingleAgentLoop({
          agentRole: "qa",
          agentName: "QA & Polish Debugger",
          model,
          project,
          userPrompt: `Verify and polish the 2D game created for: "${prompt}". Run validate_project and fix any syntax or reference issues.`,
          extraContext: `Coder summary:\n${coderSummary}`,
          maxSteps: 5,
          sendEvent,
          signal: abortController.signal
        });

        finalSummary = qaSummary || coderSummary || archSummary;
      } else {
        const roleName = mode === "fixer" ? "Live Debugger & Patcher Agent" : "Autonomous 2D Game Coding Agent";
        finalSummary = await runSingleAgentLoop({
          agentRole: "coder",
          agentName: roleName,
          model,
          project,
          userPrompt: prompt,
          maxSteps: 12,
          sendEvent,
          signal: abortController.signal
        });
      }

      const finalValidation = validateProjectFiles(project);
      project.history.push({
        role: "assistant",
        content: finalSummary || "Completed 2D game code updates.",
        timestamp: new Date().toISOString()
      });
      saveProject(project);

      sendEvent("run_completed", {
        project,
        validation: finalValidation,
        summary: finalSummary
      });
    } catch (err) {
      if (err.name !== "AbortError") {
        sendEvent("run_error", {
          message: err.message || "Unexpected error during coding agent execution"
        });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
    return;
  }

  let relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const safeFile = path.normalize(path.join(PUBLIC_DIR, relPath));
  if (!safeFile.startsWith(PUBLIC_DIR) || !fs.existsSync(safeFile) || fs.statSync(safeFile).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(safeFile).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(safeFile).pipe(res);
});

server.listen(PORT, () => {
  console.log(`\n🚀 DeepSeek 2D Game Coding Agent Studio running at http://localhost:${server.address().port}`);
  console.log(`   • DeepSeek Base URL : ${DEEPSEEK_BASE_URL}`);
  console.log(`   • Default Model     : ${DEFAULT_MODEL}`);
  console.log(`   • API Key Loaded    : ${DEEPSEEK_API_KEY ? "Yes (.env)" : "Missing!"}\n`);
});
