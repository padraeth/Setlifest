// @ts-nocheck
// Roadmap data model + helpers (no UI): split out of
// RoadmapWorkspace.tsx so the app shell can normalize/seed
// roadmaps at startup without loading the whole node-canvas
// component — the canvas itself is lazy-loaded on first open
// (see App.tsx), which keeps reload/startup fast.
export const ROADMAP_NODE_W = 292;
export const ROADMAP_NODE_H = 156;

// Rough wrapped-line count for a text inside the node card, counting
// explicit newlines. Divisors are deliberately conservative (fewer
// chars per line than usually fit) so the estimated height never
// clips the last line.
export function wrappedLineCount(text, charsPerLine) {
  if (!text) return 0;
  return text
    .split('\n')
    .reduce(
      (sum, part) => sum + Math.max(1, Math.ceil(part.length / charsPerLine)),
      0
    );
}

// Which fields each node type actually needs. Progress/status live
// only on tasks and the main goal (milestone). A resource/note
// (منبع/یادداشت) is not something you "do": it gets no status
// (انجام نشده/در حال انجام/...), no progress, no start date or
// deadline, no priority and no checklist. A habit (عادت/روتین) links
// to real habits from the app instead, so it also has no status or
// progress, no checklist and no start date or deadline. The main
// goal has no checklist of its own either. Progress and status are
// never automatic: the user sets both by hand on task and goal
// nodes, and can hide a node's progress bar (showProgressBar).
// Values already stored on a node are left untouched in the data —
// they simply stop showing, and reappear if the type changes back.
export function roadmapNodeCaps(type) {
  switch (type) {
    case 'milestone':
      return {
        status: true,
        progress: true,
        checklist: false,
        priority: true,
        startDate: true,
        deadline: true
      };
    case 'habit':
      return {
        status: false,
        progress: false,
        checklist: false,
        priority: true,
        startDate: false,
        deadline: false
      };
    case 'resource':
      return {
        status: false,
        progress: false,
        checklist: false,
        priority: false,
        startDate: false,
        deadline: false
      };
    default: // task
      return {
        status: true,
        progress: true,
        checklist: true,
        priority: true,
        startDate: true,
        deadline: true
      };
  }
}

// Estimated node-box height, used before the real box is measured in
// the DOM (and to place the seeded starter nodes). Every node type
// shows its full title and description — nothing is clamped to two
// lines — and checklist rows wrap instead of truncating, so the box
// grows with its text. Once rendered, the measured height replaces
// this estimate (see measuredHeights in the workspace), so ports,
// edges and fit-to-view always line up with the box on screen.
export function roadmapNodeHeight(node) {
  const title = typeof node?.title === 'string' ? node.title : '';
  const desc = typeof node?.description === 'string' ? node.description : '';
  const subs = Array.isArray(node?.subtasks) ? node.subtasks : [];
  const links = Array.isArray(node?.links) ? node.links : [];
  const milestone = node?.type === 'milestone';
  const caps = roadmapNodeCaps(node?.type);
  const widthScale = roadmapNodeWidth(node) / ROADMAP_NODE_W;
  const titleFont = roadmapNodeScaledTitleFontSize(node);
  const textScale = roadmapNodeTextScale(node);
  const titleLines = Math.max(
    1,
    wrappedLineCount(
      title,
      (milestone ? 30 : 33) *
        widthScale *
        ((milestone ? 16 : 15) / titleFont)
    )
  );
  const descLines = desc
    ? wrappedLineCount(desc, ((milestone ? 38 : 42) * widthScale) / textScale)
    : 0;
  const showSubs = caps.checklist;
  // Every subtask is shown on the card (no cap), so the height
  // estimate counts them all.
  const shownSubs = showSubs ? subs : [];
  let checklistHeight = 0;
  if (showSubs && subs.length > 0) {
    const rowsHeight = shownSubs.reduce(
      (sum, sub) =>
        sum +
        Math.max(
          Math.round(26 * textScale),
          wrappedLineCount(sub.title || '', (36 * widthScale) / textScale) *
            Math.round(20 * textScale) +
            6
        ),
      0
    );
    checklistHeight =
      10 +
      rowsHeight +
      Math.max(0, shownSubs.length - 1) * 4;
  }
  const showBar = caps.progress && node?.showProgressBar !== false;
  const showFooter =
    showBar ||
    (caps.checklist && subs.length > 0) ||
    (caps.deadline && Boolean(node?.deadline)) ||
    (node?.type !== 'habit' && links.length > 0);
  // padding (28) + header row (36) + gap above the title (10)
  let height = 74 + titleLines * Math.round(titleFont * 1.75);
  if (desc)
    height +=
      (milestone ? 8 : 6) +
      descLines * Math.round((milestone ? 24 : 20) * textScale);
  height += checklistHeight;
  const habitCount =
    node?.type === 'habit' ? roadmapNodeHabitIds(node).length : 0;
  if (habitCount > 0) height += 10 + habitCount * 36 + (habitCount - 1) * 6;
  // Room for the divider line between good and bad habits (the exact
  // height is measured from the DOM once rendered).
  if (habitCount > 1) height += 10;
  if (showFooter) height += 10 + 17 + (showBar ? 14 : 0);
  // A user-resized box keeps at least its chosen height; taller
  // content still grows it so text is never clipped.
  return Math.max(height, roadmapNodeCustomHeight(node));
}

export const ROADMAP_NODE_TYPES = [
  {
    id: 'milestone',
    fa: 'هدف اصلی / فاز',
    en: 'Milestone',
    descFa: 'نقطه شروع یا مرحله کلان مسیر',
    descEn: 'Start point or a major phase',
    color: '#F59E0B',
    icon: 'Target',
    titleFa: 'هدف اصلی',
    titleEn: 'Milestone'
  },
  {
    id: 'task',
    fa: 'اقدام / تسک',
    en: 'Task',
    descFa: 'کار اجرایی با پیشرفت و وضعیت',
    descEn: 'Actionable step with progress',
    color: '#3B82F6',
    icon: 'ListTodo',
    titleFa: 'تسک جدید',
    titleEn: 'New task'
  },
  {
    id: 'habit',
    fa: 'عادت / روتین',
    en: 'Habit',
    descFa: 'فعالیت تکرارشونده در مسیر',
    descEn: 'A repeating routine on the path',
    color: '#22C55E',
    icon: 'Repeat',
    titleFa: 'عادت جدید',
    titleEn: 'New habit'
  },
  {
    id: 'resource',
    fa: 'منبع / یادداشت',
    en: 'Resource / Note',
    descFa: 'لینک یا توضیح کمکی هر مرحله',
    descEn: 'Link or note attached to a step',
    color: '#06B6D4',
    icon: 'StickyNote',
    titleFa: 'یادداشت',
    titleEn: 'Note'
  }
];

// Icon names a node may carry. The actual icon components live in
// RoadmapWorkspace.tsx (NODE_ICONS there); this data module only
// validates the stored name, so it keeps the plain name list —
// referencing the component map here crashed the whole app with
// "NODE_ICONS is not defined" whenever saved roadmaps normalized.
export const ROADMAP_NODE_ICON_NAMES = [
  'ListTodo',
  'Repeat',
  'StickyNote',
  'Target',
  'Trophy',
  'BookOpen',
  'Zap',
  'Heart',
  'Code',
  'Coffee',
  'Star',
  'Compass',
  'Wallet',
  'Dumbbell',
  'Brain',
  'Globe'
];

const NODE_TYPE_IDS = ROADMAP_NODE_TYPES.map((x) => x.id);
export const roadmapTypeMeta = (type) =>
  ROADMAP_NODE_TYPES.find((x) => x.id === type) || ROADMAP_NODE_TYPES[1];

export const ROADMAP_STATUSES = [
  { id: 'todo', fa: 'انجام نشده', en: 'To do', color: '#94A3B8' },
  { id: 'doing', fa: 'در حال انجام', en: 'In progress', color: '#3B82F6' },
  { id: 'done', fa: 'تکمیل شده', en: 'Done', color: '#22C55E' },
  { id: 'paused', fa: 'متوقف شده', en: 'Paused', color: '#F59E0B' }
];
const STATUS_IDS = ROADMAP_STATUSES.map((x) => x.id);
export const statusMeta = (status) =>
  ROADMAP_STATUSES.find((x) => x.id === status) || ROADMAP_STATUSES[0];

export const PRIORITIES = [
  { id: 'low', fa: 'کم', en: 'Low', color: '#94A3B8' },
  { id: 'normal', fa: 'معمولی', en: 'Normal', color: '#3B82F6' },
  { id: 'high', fa: 'بالا', en: 'High', color: '#EF4444' }
];


export const clamp = (v, min, max) =>
  Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
export const ROADMAP_NODE_MIN_W = 200;
export const ROADMAP_NODE_MAX_W = 560;
export const ROADMAP_NODE_MIN_H = 110;
export const ROADMAP_NODE_MAX_H = 900;
// Each box carries its own width and height, resized by dragging its
// corner handle in both directions (there is no size control in the
// editor). Height is a floor: content taller than the chosen height
// still grows the box so nothing is clipped. 0 = auto (fits content).
export function roadmapNodeWidth(node) {
  const w = Number(node?.width);
  return Number.isFinite(w) && w > 0
    ? clamp(Math.round(w), ROADMAP_NODE_MIN_W, ROADMAP_NODE_MAX_W)
    : ROADMAP_NODE_W;
}
export function roadmapNodeCustomHeight(node) {
  const h = Number(node?.height);
  return Number.isFinite(h) && h > 0
    ? clamp(Math.round(h), ROADMAP_NODE_MIN_H, ROADMAP_NODE_MAX_H)
    : 0;
}
// Each box carries its own title font size, set with the A−/A+ option
// beside the title when the box is tapped. 0 = auto (the type default:
// milestone 16, everything else 15).
export const ROADMAP_TITLE_FONT_MIN = 11;
export const ROADMAP_TITLE_FONT_MAX = 32;
// Text scales WITH the box: resizing a node bigger/smaller scales
// title, description and subtasks proportionally so the text always
// fits the box the user chose. Width is the main driver; a custom
// height adds a gentler pull. The manual A-/A+ size is the BASE at
// the default box width (292) and acts as a multiplier on top.
export function roadmapNodeTextScale(node) {
  const widthScale = roadmapNodeWidth(node) / ROADMAP_NODE_W;
  const customHeight = roadmapNodeCustomHeight(node);
  const heightScale = customHeight
    ? clamp(customHeight / ROADMAP_NODE_H, 0.7, 2.4)
    : 1;
  return clamp(
    Math.pow(widthScale, 0.72) * Math.pow(heightScale, 0.28),
    0.62,
    2.3
  );
}
export function roadmapNodeScaledTitleFontSize(node) {
  return Math.round(
    clamp(roadmapNodeTitleFontSize(node) * roadmapNodeTextScale(node), 9, 64)
  );
}
export function roadmapNodeTitleFontSize(node) {
  const v = Number(node?.titleFontSize);
  if (Number.isFinite(v) && v > 0)
    return clamp(
      Math.round(v),
      ROADMAP_TITLE_FONT_MIN,
      ROADMAP_TITLE_FONT_MAX
    );
  return node?.type === 'milestone' ? 16 : 15;
}
// Text placement inside the box (v1.3.8, AI-controllable): titles are
// CENTRED in the box by default — the user complained the «Trade» text
// sat beside the box instead of in its middle. `textAlign` is
// center|left|right|start; `verticalAlign` (top|center|bottom) places
// the whole content block inside a taller box.
export const ROADMAP_TEXT_ALIGNS = ['center', 'left', 'right', 'start'];
export const ROADMAP_VERTICAL_ALIGNS = ['top', 'center', 'bottom'];
export function roadmapNodeTextAlign(node) {
  return ROADMAP_TEXT_ALIGNS.includes(node?.textAlign)
    ? node.textAlign
    : 'center';
}
export function roadmapNodeVerticalAlign(node) {
  return ROADMAP_VERTICAL_ALIGNS.includes(node?.verticalAlign)
    ? node.verticalAlign
    : 'top';
}
// A habit node can link any number of the app's habits. `habitIds` is
// the list; the legacy single `habitId` is migrated into it and kept
// in sync (first entry) for older backups.
export function roadmapNodeHabitIds(node) {
  const ids = [];
  const push = (id) => {
    if (typeof id === 'string' && id && !ids.includes(id))
      ids.push(id.slice(0, 80));
  };
  if (Array.isArray(node?.habitIds)) node.habitIds.forEach(push);
  push(node?.habitId);
  return ids.slice(0, 100);
}
const isHexColor = (v) =>
  typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
const cleanText = (v, max) =>
  typeof v === 'string' ? v.slice(0, max) : '';
const cleanDate = (v) =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';

export function newRoadmapNodeId(prefix = 'node') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Progress rule (node AND roadmap level): progress is derived
// ONLY from actual completion — ticked subtasks (done/total,
// 0/12 is 0%), or a done status on a node without subtasks
// (100%). A stored, manual-slider or AI-invented percent never
// counts: nothing ticked and nothing done is always 0%.
export function roadmapNodeProgress(node) {
  const subs = Array.isArray(node?.subtasks) ? node.subtasks : [];
  if (subs.length > 0) {
    return Math.round((subs.filter((x) => x?.done).length / subs.length) * 100);
  }
  return node?.status === 'done' ? 100 : 0;
}

// Overall roadmap progress is the average of the DERIVED node
// progress values on its task and main-goal nodes (habit and
// resource nodes are not things you complete). No such nodes
// means 0%.
export function roadmapWorkspaceProgress(nodes) {
  const list = (Array.isArray(nodes) ? nodes : []).filter(
    (n) => n?.type === 'task' || n?.type === 'milestone'
  );
  if (list.length === 0) return 0;
  return Math.round(
    list.reduce((sum, n) => sum + roadmapNodeProgress(n), 0) / list.length
  );
}

function normalizeNode(raw, index) {
  if (!raw || typeof raw !== 'object') return null;
  const type = NODE_TYPE_IDS.includes(raw.type) ? raw.type : 'task';
  const meta = roadmapTypeMeta(type);
  const pos = raw.position || {};
  const px = Number(pos.x);
  const py = Number(pos.y);
  return {
    id:
      typeof raw.id === 'string' && raw.id
        ? raw.id.slice(0, 80)
        : `node-${index}`,
    type,
    title: cleanText(raw.title, 200),
    description: cleanText(raw.description, 2000),
    icon: ROADMAP_NODE_ICON_NAMES.includes(raw.icon) ? raw.icon : meta.icon,
    color: isHexColor(raw.color) ? raw.color : meta.color,
    status: STATUS_IDS.includes(raw.status) ? raw.status : 'todo',
    // Stored progress is migrated to the derived value on load:
    // ticked subtasks, or 100 only when status is done.
    progress: roadmapNodeProgress({
      subtasks: (Array.isArray(raw.subtasks) ? raw.subtasks : []).filter(
        (x) => x && typeof x.title === 'string'
      ),
      status: STATUS_IDS.includes(raw.status) ? raw.status : 'todo'
    }),
    // The progress bar shows unless the user hid it for this node.
    showProgressBar: raw.showProgressBar !== false,
    subtasks: (Array.isArray(raw.subtasks) ? raw.subtasks : [])
      .filter((s) => s && typeof s.title === 'string')
      .slice(0, 100)
      .map((s, i) => ({
        id: typeof s.id === 'string' && s.id ? s.id : `sub-${index}-${i}`,
        title: s.title.slice(0, 300),
        done: Boolean(s.done)
      })),
    startDate: cleanDate(raw.startDate),
    deadline: cleanDate(raw.deadline),
    priority: ['low', 'normal', 'high'].includes(raw.priority)
      ? raw.priority
      : 'normal',
    tags: (Array.isArray(raw.tags) ? raw.tags : [])
      .filter((x) => typeof x === 'string' && x.trim())
      .slice(0, 20)
      .map((x) => x.trim().slice(0, 40)),
    links: (Array.isArray(raw.links) ? raw.links : [])
      .filter((l) => l && typeof l.url === 'string' && l.url.trim())
      .slice(0, 30)
      .map((l, i) => ({
        id: typeof l.id === 'string' && l.id ? l.id : `link-${index}-${i}`,
        url: l.url.trim().slice(0, 2000),
        label: cleanText(l.label, 120)
      })),
    notes: cleanText(raw.notes, 4000),
    width: roadmapNodeWidth(raw),
    height: roadmapNodeCustomHeight(raw),
    titleFontSize:
      Number(raw.titleFontSize) > 0
        ? clamp(
            Math.round(Number(raw.titleFontSize)),
            ROADMAP_TITLE_FONT_MIN,
            ROADMAP_TITLE_FONT_MAX
          )
        : 0,
    textAlign: roadmapNodeTextAlign(raw),
    verticalAlign: roadmapNodeVerticalAlign(raw),
    // Habit nodes link to real habits from the app's habits section —
    // any number of them; habitId mirrors the first for old backups.
    habitIds: roadmapNodeHabitIds(raw),
    habitId: roadmapNodeHabitIds(raw)[0] || '',
    position: {
      x: Number.isFinite(px) ? clamp(px, -20000, 20000) : 80 + index * 320,
      y: Number.isFinite(py) ? clamp(py, -20000, 20000) : 80
    }
  };
}

export function emptyRoadmapWorkspace() {
  return {
    version: 1,
    theme: 'dark',
    viewport: { x: 48, y: 48, zoom: 1 },
    nodes: [],
    edges: [],
    autoSeeded: false
  };
}

// A brand-new roadmap box opens on a canvas that already holds its goal:
// a milestone node with the box name + goal, and a note node under it with
// the box description, connected together. `autoSeeded` marks that this
// happened once, so deleting every node later does not resurrect them.
export function seededRoadmapWorkspace(box, isEn) {
  const milestone = normalizeNode(
    {
      id: newRoadmapNodeId('node'),
      type: 'milestone',
      title: cleanText(box?.title, 200) || (isEn ? 'Roadmap' : 'نقشه راه'),
      description: cleanText(box?.goal, 1000),
      icon: 'Target',
      color: isHexColor(box?.color) ? box.color : undefined,
      position: { x: 0, y: 0 }
    },
    0
  );
  const note = normalizeNode(
    {
      id: newRoadmapNodeId('node'),
      type: 'resource',
      title: isEn ? 'Notes' : 'توضیحات',
      description: cleanText(box?.description, 1000),
      notes: cleanText(box?.description, 1000),
      position: { x: 120, y: roadmapNodeHeight(milestone) + 56 }
    },
    1
  );
  return {
    ...emptyRoadmapWorkspace(),
    autoSeeded: true,
    nodes: [milestone, note],
    edges: [
      {
        id: newRoadmapNodeId('edge'),
        source: milestone.id,
        target: note.id,
        label: ''
      }
    ]
  };
}

// Accepts the stored workspace, or migrates the legacy numbered-step
// checklist into chained Task nodes (dividers become phase milestones).
export function normalizeRoadmapWorkspace(raw, legacyItems) {
  if (raw && typeof raw === 'object' && Array.isArray(raw.nodes)) {
    const seen = new Set();
    const nodes = [];
    raw.nodes.slice(0, 500).forEach((item, i) => {
      const node = normalizeNode(item, i);
      if (!node || seen.has(node.id)) return;
      seen.add(node.id);
      nodes.push(node);
    });
    const edgeSeen = new Set();
    const edges = (Array.isArray(raw.edges) ? raw.edges : [])
      .slice(0, 1000)
      .map((e, i) => {
        if (!e || typeof e !== 'object') return null;
        const source = typeof e.source === 'string' ? e.source : '';
        const target = typeof e.target === 'string' ? e.target : '';
        if (!seen.has(source) || !seen.has(target) || source === target)
          return null;
        const key = `${source}->${target}`;
        if (edgeSeen.has(key)) return null;
        edgeSeen.add(key);
        return {
          id:
            typeof e.id === 'string' && e.id ? e.id.slice(0, 80) : `edge-${i}`,
          source,
          target,
          label: cleanText(e.label, 120)
        };
      })
      .filter(Boolean);
    const vp = raw.viewport || {};
    return {
      version: 1,
      theme: raw.theme === 'light' ? 'light' : 'dark',
      viewport: {
        x: Number.isFinite(Number(vp.x)) ? clamp(Number(vp.x), -50000, 50000) : 48,
        y: Number.isFinite(Number(vp.y)) ? clamp(Number(vp.y), -50000, 50000) : 48,
        zoom: Number.isFinite(Number(vp.zoom))
          ? clamp(Number(vp.zoom), 0.15, 2.5)
          : 1
      },
      nodes,
      edges,
      // A canvas that already has nodes never needs the starter pair, so
      // clearing it later stays cleared.
      autoSeeded: raw.autoSeeded === true || nodes.length > 0
    };
  }
  const legacy = (Array.isArray(legacyItems) ? legacyItems : []).filter(
    (x) => x && typeof x.title === 'string'
  );
  if (legacy.length === 0) return emptyRoadmapWorkspace();
  const nodes = legacy.map((item, i) => {
    const isDivider = item.blockType === 'divider';
    const col = Math.floor(i / 4);
    const row = i % 4;
    return normalizeNode(
      {
        id: item.id || `road-${i}`,
        type: isDivider ? 'milestone' : 'task',
        title: item.title,
        color: isHexColor(item.textColor) ? item.textColor : undefined,
        status: item.done ? 'done' : 'todo',
        progress: item.done ? 100 : 0,
        position: { x: 80 + col * 400, y: 80 + row * 220 }
      },
      i
    );
  });
  const edges = [];
  for (let i = 1; i < nodes.length; i++) {
    edges.push({
      id: `edge-legacy-${i}`,
      source: nodes[i - 1].id,
      target: nodes[i].id,
      label: ''
    });
  }
  return {
    ...emptyRoadmapWorkspace(),
    nodes,
    edges,
    autoSeeded: true
  };
}

// Legacy checklist mirror (task/milestone nodes) for old backups + AI ops.
export function roadmapLegacyFromWorkspace(ws) {
  const nodes = Array.isArray(ws?.nodes) ? ws.nodes : [];
  return nodes.map((node) => ({
    id: node.id,
    title: node.title || '',
    done: node.status === 'done',
    textColor: isHexColor(node.color) ? node.color : undefined
  }));
}

export function makeRoadmapNode(type, position, isEn, titleOverride) {
  const meta = roadmapTypeMeta(type);
  return normalizeNode(
    {
      id: newRoadmapNodeId('node'),
      type: meta.id,
      title: titleOverride || (isEn ? meta.titleEn : meta.titleFa),
      position
    },
    0
  );
}
