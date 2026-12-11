// @ts-nocheck
// Roadmap Workspace — an n8n-style node canvas for Setlifest.
// Data model (stored inside the main Setlifest localStorage state as
// `roadmapWorkspace`, so backup/restore carry it):
//   { version, theme, viewport: {x, y, zoom},
//     nodes: [{ id, type, title, description, icon, color, status,
//               progress, showProgressBar, subtasks: [{id, title, done}],
//               startDate,
//               deadline, priority, tags: [], links: [{id, url, label}],
//               notes, width, height, habitIds: [], position: {x, y} }],
//     edges: [{ id, source, target, label }] }
// The old numbered-step checklist (`roadmap`) migrates into chained Task
// nodes, and a legacy mirror is derived back from the nodes so older
// backups / AI operations keep working.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
BookOpen,
BoxSelect,
Brain,
Calendar,
Check,
ChevronDown,
ChevronUp,
CircleDot,
Code,
Coffee,
Compass,
Copy,
Dumbbell,
Globe,
Hand,
Heart,
LayoutGrid,
Link2,
ListTodo,
Lock,
LockOpen,
Maximize2,
Minimize2,
Moon,
Pencil,
Plus,
Redo2,
Repeat,
Scan,
Search,
Star,
StickyNote,
Sun,
Target,
Trash2,
Trophy,
Type,
Undo2,
Wallet,
Workflow,
X,
Zap
} from 'lucide-react';

export const ROADMAP_NODE_W = 292;
export const ROADMAP_NODE_H = 156;

// Rough wrapped-line count for a text inside the node card, counting
// explicit newlines. Divisors are deliberately conservative (fewer
// chars per line than usually fit) so the estimated height never
// clips the last line.
function wrappedLineCount(text, charsPerLine) {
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
  const titleFont = roadmapNodeTitleFontSize(node);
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
    ? wrappedLineCount(desc, (milestone ? 38 : 42) * widthScale)
    : 0;
  const showSubs = caps.checklist;
  const shownSubs = showSubs ? subs.slice(0, 4) : [];
  let checklistHeight = 0;
  if (showSubs && subs.length > 0) {
    const rowsHeight = shownSubs.reduce(
      (sum, sub) =>
        sum + Math.max(26, wrappedLineCount(sub.title || '', 36) * 20 + 6),
      0
    );
    checklistHeight =
      10 +
      rowsHeight +
      Math.max(0, shownSubs.length - 1) * 4 +
      (subs.length > shownSubs.length ? 4 + 26 : 0);
  }
  const showBar = caps.progress && node?.showProgressBar !== false;
  const showFooter =
    showBar ||
    (caps.checklist && subs.length > 0) ||
    (caps.deadline && Boolean(node?.deadline)) ||
    (node?.type !== 'habit' && links.length > 0);
  // padding (28) + header row (36) + gap above the title (10)
  let height = 74 + titleLines * Math.round(titleFont * 1.75);
  if (desc) height += (milestone ? 8 : 6) + descLines * (milestone ? 24 : 20);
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
const statusMeta = (status) =>
  ROADMAP_STATUSES.find((x) => x.id === status) || ROADMAP_STATUSES[0];

const PRIORITIES = [
  { id: 'low', fa: 'کم', en: 'Low', color: '#94A3B8' },
  { id: 'normal', fa: 'معمولی', en: 'Normal', color: '#3B82F6' },
  { id: 'high', fa: 'بالا', en: 'High', color: '#EF4444' }
];

const NODE_ICONS = {
  ListTodo,
  Repeat,
  StickyNote,
  Target,
  Trophy,
  BookOpen,
  Zap,
  Heart,
  Code,
  Coffee,
  Star,
  Compass,
  Wallet,
  Dumbbell,
  Brain,
  Globe
};

const COLOR_SWATCHES = [
  '#3B82F6',
  '#22C55E',
  '#F59E0B',
  '#EF4444',
  '#A855F7',
  '#EC4899',
  '#06B6D4',
  '#F97316',
  '#EAB308',
  '#94A3B8'
];

const clamp = (v, min, max) =>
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

// Progress is manual only: the value the user set with the slider on
// a task or main-goal node. Ticking checklist items or connecting
// task nodes never moves it, and the status is likewise set by hand.
export function roadmapNodeProgress(node) {
  const p = Number(node?.progress);
  return Number.isFinite(p) ? clamp(Math.round(p), 0, 100) : 0;
}

// Overall roadmap progress is the average of the manual progress
// values on its task and main-goal nodes.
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
    icon: NODE_ICONS[raw.icon] ? raw.icon : meta.icon,
    color: isHexColor(raw.color) ? raw.color : meta.color,
    status: STATUS_IDS.includes(raw.status) ? raw.status : 'todo',
    progress: clamp(Math.round(Number(raw.progress) || 0), 0, 100),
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

export function RoadmapWorkspace({ value, onChange, isEn, onBack, title, habits }) {
  const t = (fa, en) => (isEn ? en : fa);
  const [ws, setWs] = useState(() => normalizeRoadmapWorkspace(value));
  const [viewport, setViewport] = useState(
    () => normalizeRoadmapWorkspace(value).viewport
  );
  const [selectedIds, setSelectedIds] = useState([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState(null);
  const [inspectorId, setInspectorId] = useState(null);
  // Tapping a node opens minimal details first; the pencil switches
  // the same panel into the full editor.
  const [inspectorMode, setInspectorMode] = useState('view');
  const [habitPickerOpen, setHabitPickerOpen] = useState(false);
  const openInspector = (id, mode = 'view') => {
    setInspectorId(id);
    setInspectorMode(mode);
    setHabitPickerOpen(false);
  };
  const habitList = Array.isArray(habits) ? habits : [];
  const habitById = new Map(habitList.map((h) => [h.id, h]));
  // Selected habits are shown grouped — good habits first, then a
  // divider line, then the bad ones (deleted/unknown habits last).
  const groupLinkedHabits = (linked) =>
    ['good', 'bad', 'other']
      .map((kind) => ({
        kind,
        items: linked.filter(
          ({ habit }) =>
            (habit?.kind === 'good' || habit?.kind === 'bad'
              ? habit.kind
              : 'other') === kind
        )
      }))
      .filter((group) => group.items.length > 0);
  const [palette, setPalette] = useState(null); // {mode:'add'|'connect', fromId, side:'in'|'out', at}
  const [paletteQuery, setPaletteQuery] = useState('');
  const [locked, setLocked] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [boxMode, setBoxMode] = useState(false);
  const [connectPreview, setConnectPreview] = useState(null); // {fromId, fromPort, x, y, targetId}
  const [boxRect, setBoxRect] = useState(null);
  const [notice, setNotice] = useState('');
  const [animating, setAnimating] = useState(false);
  const [histTick, setHistTick] = useState(0);
  const [edgeLabelDraft, setEdgeLabelDraft] = useState('');
  const [newSubtask, setNewSubtask] = useState('');
  const [newLink, setNewLink] = useState('');
  // Long-press a node (~0.45s) to reveal its delete option above it.
  const [deleteMenuId, setDeleteMenuId] = useState(null);
  const [pressingId, setPressingId] = useState(null);
  // Real rendered height of each node box, measured with a
  // ResizeObserver. The box itself is height:auto so its text always
  // shows in full; ports, edges, fit-to-view and auto-layout read the
  // measured height (falling back to the estimate before first paint).
  const [measuredHeights, setMeasuredHeights] = useState({});
  const measuredRef = useRef({});
  const nodeHeight = (node) =>
    measuredRef.current[node.id] ?? roadmapNodeHeight(node);
  const portYOf = (node) => nodeHeight(node) / 2;

  const containerRef = useRef(null);
  const wsRef = useRef(ws);
  wsRef.current = ws;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const historyRef = useRef({ past: [], future: [] });
  const clipboardRef = useRef(null);
  const pasteCountRef = useRef(0);
  const gestureRef = useRef(null);
  const pointersRef = useRef(new Map());
  const lastEmitRef = useRef('');
  const coalesceRef = useRef({ key: '', at: 0 });
  const noticeTimerRef = useRef(null);
  const viewportTimerRef = useRef(null);
  const longPressTimerRef = useRef(null);

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    setPressingId(null);
  };

  // Never leave a long-press timer running past unmount.
  useEffect(
    () => () => {
      if (longPressTimerRef.current)
        clearTimeout(longPressTimerRef.current);
    },
    []
  );

  const theme = ws.theme === 'light' ? 'light' : 'dark';
  const C =
    theme === 'light'
      ? {
          bg: '#EEF2F7',
          dot: 'rgba(15,23,42,0.18)',
          panel: 'rgba(255,255,255,0.96)',
          panelBorder: 'rgba(15,23,42,0.12)',
          text: '#0F172A',
          dim: 'rgba(15,23,42,0.58)',
          input: '#F1F5F9',
          node: '#FFFFFF',
          edge: '#64748B',
          shadow: '0 14px 34px rgba(15,23,42,0.16)'
        }
      : {
          bg: '#070A11',
          dot: 'rgba(255,255,255,0.16)',
          panel: 'rgba(17,21,31,0.96)',
          panelBorder: 'rgba(255,255,255,0.11)',
          text: '#FFFFFF',
          dim: 'rgba(255,255,255,0.58)',
          input: '#161B26',
          node: '#11151F',
          edge: '#7C8DA6',
          shadow: '0 14px 34px rgba(0,0,0,0.55)'
        };

  const showNotice = (msg) => {
    setNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(''), 3200);
  };

  const emit = (next) => {
    lastEmitRef.current = JSON.stringify(next);
    onChange(next);
  };

  // Sync external changes (backup restore / AI edits) while open.
  useEffect(() => {
    const incoming = JSON.stringify(normalizeRoadmapWorkspace(value));
    if (incoming && incoming !== lastEmitRef.current) {
      const normalized = normalizeRoadmapWorkspace(value);
      if (JSON.stringify(normalized) !== JSON.stringify(wsRef.current)) {
        setWs(normalized);
        setViewport(normalized.viewport);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const pushHistory = (snapshot) => {
    const h = historyRef.current;
    h.past.push(snapshot);
    if (h.past.length > 60) h.past.shift();
    h.future = [];
    setHistTick((x) => x + 1);
  };

  // Commit nodes/edges (+ persist). coalesceKey merges rapid edits
  // (typing in the inspector) into one undo step.
  const commit = (nodes, edges, opts = {}) => {
    const current = wsRef.current;
    if (opts.history !== false) {
      const now = Date.now();
      const coalesce =
        opts.coalesceKey &&
        coalesceRef.current.key === opts.coalesceKey &&
        now - coalesceRef.current.at < 1200;
      if (!coalesce) {
        pushHistory({ nodes: current.nodes, edges: current.edges });
      }
      coalesceRef.current = { key: opts.coalesceKey || '', at: now };
    }
    const next = {
      ...current,
      // Progress/status are manual: committing never recomputes them.
      nodes,
      edges,
      viewport: viewportRef.current
    };
    setWs(next);
    emit(next);
    return next;
  };

  const persistViewport = (vp) => {
    if (viewportTimerRef.current) clearTimeout(viewportTimerRef.current);
    viewportTimerRef.current = setTimeout(() => {
      const next = { ...wsRef.current, viewport: vp };
      setWs(next);
      emit(next);
    }, 350);
  };

  const applyViewport = (vp, animate = false) => {
    const next = {
      x: clamp(vp.x, -50000, 50000),
      y: clamp(vp.y, -50000, 50000),
      zoom: clamp(vp.zoom, 0.15, 2.5)
    };
    if (animate) {
      setAnimating(true);
      setTimeout(() => setAnimating(false), 380);
    }
    setViewport(next);
    persistViewport(next);
    return next;
  };

  const containerSize = () => {
    const rect = containerRef.current?.getBoundingClientRect();
    // While the fullscreen portal is settling the rect can briefly be
    // empty; fall back to the window so fit-to-view never frames the
    // nodes against a zero-size box and leaves an empty page.
    const w =
      rect && rect.width > 50
        ? rect.width
        : typeof window !== 'undefined'
        ? window.innerWidth
        : 360;
    const h =
      rect && rect.height > 50
        ? rect.height
        : typeof window !== 'undefined'
        ? window.innerHeight
        : 560;
    return { w, h, rect };
  };

  const screenToWorld = (clientX, clientY) => {
    const { rect } = containerSize();
    const vp = viewportRef.current;
    return {
      x: (clientX - (rect?.left || 0) - vp.x) / vp.zoom,
      y: (clientY - (rect?.top || 0) - vp.y) / vp.zoom
    };
  };

  const zoomAt = (factor, center) => {
    const vp = viewportRef.current;
    const { w, h } = containerSize();
    const cx = center?.x ?? w / 2;
    const cy = center?.y ?? h / 2;
    const zoom = clamp(vp.zoom * factor, 0.15, 2.5);
    const worldX = (cx - vp.x) / vp.zoom;
    const worldY = (cy - vp.y) / vp.zoom;
    applyViewport(
      { x: cx - worldX * zoom, y: cy - worldY * zoom, zoom },
      !center
    );
  };

  const fitView = (nodesArg) => {
    const nodes = nodesArg || wsRef.current.nodes;
    const { w, h } = containerSize();
    if (nodes.length === 0) {
      applyViewport({ x: 48, y: 48, zoom: 1 }, true);
      return;
    }
    // Frame the ports and the + buttons on both sides of every node too,
    // and keep the nodes below the toolbar instead of underneath it.
    const minX = Math.min(...nodes.map((n) => n.position.x)) - 56;
    const minY = Math.min(...nodes.map((n) => n.position.y)) - 6;
    const maxX =
      Math.max(...nodes.map((n) => n.position.x + roadmapNodeWidth(n))) + 56;
    const maxY =
      Math.max(
        ...nodes.map((n) => n.position.y + nodeHeight(n))
      ) + 6;
    const topReserve = 76;
    const bottomReserve = 20;
    const zoom = clamp(
      Math.min(
        (w - 24) / Math.max(1, maxX - minX),
        (h - topReserve - bottomReserve) / Math.max(1, maxY - minY)
      ),
      0.15,
      1.6
    );
    applyViewport(
      {
        x: (w - (maxX - minX) * zoom) / 2 - minX * zoom,
        y:
          topReserve +
          (h - topReserve - bottomReserve - (maxY - minY) * zoom) / 2 -
          minY * zoom,
        zoom
      },
      true
    );
  };

  // Entering the canvas (and toggling fullscreen) frames every node in
  // the whole view, instead of reopening wherever the last pan left off.
  // Fullscreen moves the canvas into a body portal, so fit again after
  // the new layout settles — fitting against the pre-portal size left
  // the nodes off-screen on an apparently empty page.
  useEffect(() => {
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => fitView());
    });
    const timer = setTimeout(() => fitView(), 240);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen]);

  const updateNode = (id, patch, coalesceKey) => {
    if (lockedRef.current) return;
    const current = wsRef.current;
    commit(
      current.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
      current.edges,
      { coalesceKey: coalesceKey || `node:${id}` }
    );
  };

  // connectSide 'out' adds the next node on the right (from -> new);
  // 'in' adds a previous node on the left (new -> from), so a node can
  // grow the chain from both sides.
  const addNode = (type, at, connectFromId, connectSide = 'out') => {
    if (lockedRef.current) {
      showNotice(t('بوم قفل است.', 'Canvas is locked.'));
      return null;
    }
    const current = wsRef.current;
    let position = at;
    if (!position && connectFromId) {
      const from = current.nodes.find((n) => n.id === connectFromId);
      if (from) {
        let y = from.position.y;
        const x =
          connectSide === 'in'
            ? from.position.x - ROADMAP_NODE_W - 110
            : from.position.x + roadmapNodeWidth(from) + 110;
        while (
          current.nodes.some(
            (n) =>
              n.position.x < x + ROADMAP_NODE_W &&
              n.position.x + roadmapNodeWidth(n) > x &&
              n.position.y < y + ROADMAP_NODE_H &&
              n.position.y + nodeHeight(n) > y
          )
        ) {
          y += ROADMAP_NODE_H + 44;
        }
        position = { x, y };
      }
    }
    if (!position) {
      const { w, h } = containerSize();
      const vp = viewportRef.current;
      const cascade = (current.nodes.length % 5) * 28;
      position = {
        x: (w / 2 - vp.x) / vp.zoom - ROADMAP_NODE_W / 2 + cascade,
        y: (h / 2 - vp.y) / vp.zoom - ROADMAP_NODE_H / 2 + cascade
      };
    }
    const node = makeRoadmapNode(type, position, isEn);
    const edges = connectFromId
      ? [
          ...current.edges,
          connectSide === 'in'
            ? {
                id: newRoadmapNodeId('edge'),
                source: node.id,
                target: connectFromId,
                label: ''
              }
            : {
                id: newRoadmapNodeId('edge'),
                source: connectFromId,
                target: node.id,
                label: ''
              }
        ]
      : current.edges;
    commit([...current.nodes, node], edges);
    setSelectedIds([node.id]);
    setSelectedEdgeId(null);
    openInspector(node.id, 'edit');
    setPalette(null);
    setPaletteQuery('');
    return node;
  };

  const deleteSelection = (idsArg) => {
    if (lockedRef.current) return;
    const current = wsRef.current;
    if (!idsArg && selectedEdgeId) {
      commit(
        current.nodes,
        current.edges.filter((e) => e.id !== selectedEdgeId)
      );
      setSelectedEdgeId(null);
      return;
    }
    const targetIds = idsArg || selectedIds;
    if (targetIds.length === 0) return;
    const ids = new Set(targetIds);
    commit(
      current.nodes.filter((n) => !ids.has(n.id)),
      current.edges.filter((e) => !ids.has(e.source) && !ids.has(e.target))
    );
    setSelectedIds([]);
    setDeleteMenuId(null);
    if (inspectorId && ids.has(inspectorId)) setInspectorId(null);
  };

  const copySelection = () => {
    const ids = new Set(selectedIds);
    if (ids.size === 0) return;
    const current = wsRef.current;
    clipboardRef.current = {
      nodes: current.nodes.filter((n) => ids.has(n.id)),
      edges: current.edges.filter(
        (e) => ids.has(e.source) && ids.has(e.target)
      )
    };
    pasteCountRef.current = 0;
    showNotice(
      t(`${ids.size} گره کپی شد.`, `${ids.size} node(s) copied.`)
    );
  };

  const pasteClipboard = (source) => {
    if (lockedRef.current) return;
    const clip = source || clipboardRef.current;
    if (!clip || clip.nodes.length === 0) return;
    pasteCountRef.current += 1;
    const offset = 44 * pasteCountRef.current;
    const idMap = new Map();
    const nodes = clip.nodes.map((n) => {
      const id = newRoadmapNodeId('node');
      idMap.set(n.id, id);
      return {
        ...JSON.parse(JSON.stringify(n)),
        id,
        position: { x: n.position.x + offset, y: n.position.y + offset }
      };
    });
    const edges = clip.edges.map((e) => ({
      ...e,
      id: newRoadmapNodeId('edge'),
      source: idMap.get(e.source),
      target: idMap.get(e.target)
    }));
    const current = wsRef.current;
    commit([...current.nodes, ...nodes], [...current.edges, ...edges]);
    setSelectedIds(nodes.map((n) => n.id));
    if (nodes.length === 1) openInspector(nodes[0].id);
    else setInspectorId(null);
  };

  const duplicateSelection = (idsArg) => {
    const ids = new Set(idsArg || selectedIds);
    if (ids.size === 0) return;
    const current = wsRef.current;
    pasteClipboard({
      nodes: current.nodes.filter((n) => ids.has(n.id)),
      edges: current.edges.filter(
        (e) => ids.has(e.source) && ids.has(e.target)
      )
    });
  };

  const undo = () => {
    const h = historyRef.current;
    const prev = h.past.pop();
    if (!prev) return;
    h.future.push({
      nodes: wsRef.current.nodes,
      edges: wsRef.current.edges
    });
    setHistTick((x) => x + 1);
    commit(prev.nodes, prev.edges, { history: false });
    setSelectedIds([]);
    setSelectedEdgeId(null);
    setDeleteMenuId(null);
  };

  const redo = () => {
    const h = historyRef.current;
    const nextSnap = h.future.pop();
    if (!nextSnap) return;
    h.past.push({
      nodes: wsRef.current.nodes,
      edges: wsRef.current.edges
    });
    setHistTick((x) => x + 1);
    commit(nextSnap.nodes, nextSnap.edges, { history: false });
    setSelectedIds([]);
    setSelectedEdgeId(null);
    setDeleteMenuId(null);
  };

  const autoLayout = () => {
    if (lockedRef.current) return;
    const current = wsRef.current;
    if (current.nodes.length === 0) return;
    const level = new Map(current.nodes.map((n) => [n.id, 0]));
    for (let pass = 0; pass < current.nodes.length; pass++) {
      let changed = false;
      for (const e of current.edges) {
        const next = (level.get(e.source) || 0) + 1;
        if (next > (level.get(e.target) || 0) && next < 60) {
          level.set(e.target, next);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const rowY = new Map();
    const levelWidth = new Map();
    current.nodes.forEach((n) => {
      const lv = level.get(n.id) || 0;
      levelWidth.set(
        lv,
        Math.max(levelWidth.get(lv) || 0, roadmapNodeWidth(n))
      );
    });
    const levelX = new Map();
    let cursorX = 80;
    [...levelWidth.keys()]
      .sort((a, b) => a - b)
      .forEach((lv) => {
        levelX.set(lv, cursorX);
        cursorX += (levelWidth.get(lv) || ROADMAP_NODE_W) + 110;
      });
    const nodes = current.nodes.map((n) => {
      const lv = level.get(n.id) || 0;
      const y = rowY.get(lv) ?? 80;
      rowY.set(lv, y + nodeHeight(n) + 44);
      return {
        ...n,
        position: { x: levelX.get(lv) ?? 80, y }
      };
    });
    setAnimating(true);
    setTimeout(() => setAnimating(false), 450);
    commit(nodes, current.edges);
    setTimeout(() => fitView(nodes), 60);
  };

  const toggleTheme = () => {
    const next = {
      ...wsRef.current,
      theme: theme === 'dark' ? 'light' : 'dark',
      viewport: viewportRef.current
    };
    setWs(next);
    emit(next);
  };

  // ----- Pointer gestures: pan / pinch-zoom / node drag / connect / box --
  const nodeAtWorld = (point, excludeId) =>
    [...wsRef.current.nodes]
      .reverse()
      .find(
        (n) =>
          n.id !== excludeId &&
          point.x >= n.position.x - 14 &&
          point.x <= n.position.x + roadmapNodeWidth(n) + 14 &&
          point.y >= n.position.y - 10 &&
          point.y <= n.position.y + nodeHeight(n) + 10
      );

  const onPointerDown = (e) => {
    if (e.target.closest('[data-ui]')) return;
    const container = containerRef.current;
    if (!container) return;
    container.setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      gestureRef.current = {
        kind: 'pinch',
        startDist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        startMid: {
          x: (pts[0].x + pts[1].x) / 2,
          y: (pts[0].y + pts[1].y) / 2
        },
        startViewport: { ...viewportRef.current }
      };
      setConnectPreview(null);
      setBoxRect(null);
      cancelLongPress();
      return;
    }
    if (pointersRef.current.size > 2) return;

    const resizeEl = e.target.closest('[data-resize]');
    if (resizeEl && !lockedRef.current) {
      const id = resizeEl.getAttribute('data-node-id');
      const node = wsRef.current.nodes.find((n) => n.id === id);
      if (node) {
        gestureRef.current = {
          kind: 'resize',
          id,
          startX: e.clientX,
          startY: e.clientY,
          startWidth: roadmapNodeWidth(node),
          startHeight: nodeHeight(node),
          snapshot: {
            nodes: wsRef.current.nodes,
            edges: wsRef.current.edges
          },
          moved: false
        };
        return;
      }
    }

    const portEl = e.target.closest('[data-port]');
    const nodeEl = e.target.closest('[data-node-id]');
    const world = screenToWorld(e.clientX, e.clientY);

    if (portEl && !lockedRef.current) {
      const fromId = portEl.getAttribute('data-node-id');
      const fromPort = portEl.getAttribute('data-port');
      gestureRef.current = {
        kind: 'connect',
        fromId,
        fromPort,
        startX: e.clientX,
        startY: e.clientY,
        moved: false
      };
      setConnectPreview({ fromId, fromPort, x: world.x, y: world.y, targetId: null });
      return;
    }

    if (nodeEl) {
      const id = nodeEl.getAttribute('data-node-id');
      let nextSelection = selectedIds;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        nextSelection = selectedIds.includes(id)
          ? selectedIds.filter((x) => x !== id)
          : [...selectedIds, id];
        setSelectedIds(nextSelection);
      } else if (!selectedIds.includes(id)) {
        nextSelection = [id];
        setSelectedIds(nextSelection);
      }
      setSelectedEdgeId(null);
      const starts = new Map(
        wsRef.current.nodes
          .filter((n) => nextSelection.includes(n.id))
          .map((n) => [n.id, { ...n.position }])
      );
      const gesture = {
        kind: 'node',
        id,
        startX: e.clientX,
        startY: e.clientY,
        starts,
        snapshot: {
          nodes: wsRef.current.nodes,
          edges: wsRef.current.edges
        },
        moved: false,
        additive: Boolean(e.shiftKey || e.metaKey || e.ctrlKey),
        // Long-press: holding the node still briefly reveals its
        // delete option instead of opening the inspector.
        pressPending: false,
        longPressed: false
      };
      gestureRef.current = gesture;
      if (!lockedRef.current && e.isPrimary && e.button === 0) {
        gesture.pressPending = true;
        setPressingId(id);
        if (longPressTimerRef.current)
          clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = setTimeout(() => {
          longPressTimerRef.current = null;
          setPressingId(null);
          if (gestureRef.current !== gesture || !gesture.pressPending)
            return;
          gesture.pressPending = false;
          gesture.longPressed = true;
          setSelectedIds([id]);
          setSelectedEdgeId(null);
          setInspectorId(null);
          setPalette(null);
          setDeleteMenuId(id);
          try {
            navigator.vibrate?.(20);
          } catch {
            // vibration is a nicety, never required
          }
        }, 450);
      }
      return;
    }

    gestureRef.current = {
      kind: boxMode || e.shiftKey ? 'box' : 'pan',
      startX: e.clientX,
      startY: e.clientY,
      startViewport: { ...viewportRef.current },
      startWorld: world,
      moved: false
    };
  };

  const onPointerMove = (e) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    const gesture = gestureRef.current;
    if (!gesture) return;

    if (gesture.kind === 'pinch' && pointersRef.current.size >= 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const mid = {
        x: (pts[0].x + pts[1].x) / 2,
        y: (pts[0].y + pts[1].y) / 2
      };
      const { rect } = containerSize();
      const start = gesture.startViewport;
      const zoom = clamp(
        start.zoom * (dist / Math.max(1, gesture.startDist)),
        0.15,
        2.5
      );
      const anchorX = gesture.startMid.x - (rect?.left || 0);
      const anchorY = gesture.startMid.y - (rect?.top || 0);
      const worldX = (anchorX - start.x) / start.zoom;
      const worldY = (anchorY - start.y) / start.zoom;
      const next = {
        x: mid.x - (rect?.left || 0) - worldX * zoom,
        y: mid.y - (rect?.top || 0) - worldY * zoom,
        zoom
      };
      setViewport(next);
      persistViewport(next);
      return;
    }

    const dx = e.clientX - gesture.startX;
    const dy = e.clientY - gesture.startY;
    if (Math.hypot(dx, dy) > 5) gesture.moved = true;

    if (gesture.kind === 'pan') {
      const next = {
        ...gesture.startViewport,
        x: gesture.startViewport.x + dx,
        y: gesture.startViewport.y + dy
      };
      setViewport(next);
      persistViewport(next);
    } else if (gesture.kind === 'box') {
      const world = screenToWorld(e.clientX, e.clientY);
      setBoxRect({
        x1: gesture.startWorld.x,
        y1: gesture.startWorld.y,
        x2: world.x,
        y2: world.y
      });
    } else if (gesture.kind === 'node') {
      // The box follows the finger almost immediately — only a few
      // pixels of slop separate a tap/hold from a drag, so moving a
      // box never needs a big push first. Starting to drag cancels
      // the long-press; once the delete option is revealed the node
      // stays put until the finger lifts.
      if (gesture.longPressed) return;
      if (gesture.pressPending) {
        if (Math.hypot(dx, dy) <= 5) return;
        gesture.pressPending = false;
        cancelLongPress();
      }
      if (lockedRef.current || !gesture.moved) return;
      const zoom = viewportRef.current.zoom;
      const nodes = wsRef.current.nodes.map((n) => {
        const start = gesture.starts.get(n.id);
        if (!start) return n;
        return {
          ...n,
          position: {
            x: Math.round(start.x + dx / zoom),
            y: Math.round(start.y + dy / zoom)
          }
        };
      });
      setWs((prev) => ({ ...prev, nodes }));
    } else if (gesture.kind === 'resize') {
      if (lockedRef.current) return;
      const zoom = viewportRef.current.zoom;
      // The corner handle resizes in both directions at once:
      // horizontal drag sets the width, vertical drag the height.
      const width = clamp(
        Math.round(gesture.startWidth + dx / zoom),
        ROADMAP_NODE_MIN_W,
        ROADMAP_NODE_MAX_W
      );
      const height = clamp(
        Math.round(gesture.startHeight + dy / zoom),
        ROADMAP_NODE_MIN_H,
        ROADMAP_NODE_MAX_H
      );
      const nodes = wsRef.current.nodes.map((n) =>
        n.id === gesture.id ? { ...n, width, height } : n
      );
      setWs((prev) => ({ ...prev, nodes }));
    } else if (gesture.kind === 'connect') {
      const world = screenToWorld(e.clientX, e.clientY);
      const target = nodeAtWorld(world, gesture.fromId);
      setConnectPreview({
        fromId: gesture.fromId,
        fromPort: gesture.fromPort,
        x: world.x,
        y: world.y,
        targetId: target?.id || null
      });
    }
  };

  const onPointerUp = (e) => {
    pointersRef.current.delete(e.pointerId);
    const gesture = gestureRef.current;
    if (!gesture) return;
    if (gesture.kind === 'pinch') {
      if (pointersRef.current.size < 2) gestureRef.current = null;
      return;
    }
    gestureRef.current = null;
    cancelLongPress();

    if (gesture.kind === 'pan') {
      if (!gesture.moved) {
        setSelectedIds([]);
        setSelectedEdgeId(null);
        setInspectorId(null);
        setPalette(null);
        setDeleteMenuId(null);
      }
    } else if (gesture.kind === 'box') {
      if (boxRect) {
        const minX = Math.min(boxRect.x1, boxRect.x2);
        const maxX = Math.max(boxRect.x1, boxRect.x2);
        const minY = Math.min(boxRect.y1, boxRect.y2);
        const maxY = Math.max(boxRect.y1, boxRect.y2);
        const ids = wsRef.current.nodes
          .filter(
            (n) =>
              n.position.x + roadmapNodeWidth(n) > minX &&
              n.position.x < maxX &&
              n.position.y + nodeHeight(n) > minY &&
              n.position.y < maxY
          )
          .map((n) => n.id);
        setSelectedIds(ids);
      }
      setBoxRect(null);
    } else if (gesture.kind === 'node') {
      if (gesture.longPressed) {
        // The delete option is showing above the node; lifting the
        // finger must not open the inspector or commit a drag.
        setSelectedIds([gesture.id]);
      } else if (gesture.moved && !lockedRef.current) {
        pushHistory(gesture.snapshot);
        const next = { ...wsRef.current, viewport: viewportRef.current };
        setWs(next);
        emit(next);
      } else if (!gesture.additive) {
        setSelectedIds([gesture.id]);
        openInspector(gesture.id);
        setDeleteMenuId(null);
      }
    } else if (gesture.kind === 'resize') {
      if (gesture.moved && !lockedRef.current) {
        pushHistory(gesture.snapshot);
        const next = { ...wsRef.current, viewport: viewportRef.current };
        setWs(next);
        emit(next);
      }
    } else if (gesture.kind === 'connect') {
      const world = screenToWorld(e.clientX, e.clientY);
      const target = nodeAtWorld(world, gesture.fromId);
      setConnectPreview(null);
      if (target && !lockedRef.current) {
        const source =
          gesture.fromPort === 'out' ? gesture.fromId : target.id;
        const dest = gesture.fromPort === 'out' ? target.id : gesture.fromId;
        const current = wsRef.current;
        if (
          !current.edges.some(
            (edge) => edge.source === source && edge.target === dest
          )
        ) {
          commit(current.nodes, [
            ...current.edges,
            { id: newRoadmapNodeId('edge'), source, target: dest, label: '' }
          ]);
          showNotice(t('اتصال ساخته شد.', 'Connection created.'));
        }
      } else if (!gesture.moved) {
        // A plain tap on either port opens the add menu for that side:
        // output port adds the next node, input port a previous one.
        setPalette({
          mode: 'connect',
          fromId: gesture.fromId,
          side: gesture.fromPort,
          at: null
        });
        setPaletteQuery('');
        setDeleteMenuId(null);
      }
    }
  };

  // Wheel zoom (non-passive so the page does not scroll under the canvas)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e) => {
      if (e.target.closest('[data-ui]')) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      const target = e.target;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === 'Escape') {
        if (deleteMenuId) setDeleteMenuId(null);
        else if (palette) setPalette(null);
        else if (inspectorId) setInspectorId(null);
        else if (fullscreen) setFullscreen(false);
        else {
          setSelectedIds([]);
          setSelectedEdgeId(null);
        }
        return;
      }
      if (typing) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === 'c') {
        copySelection();
      } else if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        pasteClipboard();
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedIds(wsRef.current.nodes.map((n) => n.id));
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelection();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Lock page scroll while fullscreen
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [fullscreen]);

  const inspectorNode = ws.nodes.find((n) => n.id === inspectorId) || null;
  const selectedEdge = ws.edges.find((e) => e.id === selectedEdgeId) || null;
  const overallProgress = roadmapWorkspaceProgress(ws.nodes);

  // Opening the habit picker (e.g. from the minimal details) scrolls
  // the editor straight to it instead of leaving it below the fold.
  useEffect(() => {
    if (!habitPickerOpen || inspectorMode !== 'edit') return;
    const timer = setTimeout(() => {
      document
        .getElementById('rm-habit-picker')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    return () => clearTimeout(timer);
  }, [habitPickerOpen, inspectorMode]);

  useEffect(() => {
    setEdgeLabelDraft(selectedEdge?.label || '');
    setNewSubtask('');
    setNewLink('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEdgeId, inspectorId]);

  const edgePath = (source, target) => {
    const x1 = source.position.x + roadmapNodeWidth(source);
    const y1 = source.position.y + portYOf(source);
    const x2 = target.position.x;
    const y2 = target.position.y + portYOf(target);
    const bend = Math.max(56, Math.abs(x2 - x1) / 2);
    return {
      d: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`,
      midX: (x1 + x2) / 2,
      midY: (y1 + y2) / 2
    };
  };

  const [canvasSize, setCanvasSize] = useState({ w: 360, h: 560 });
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () =>
      setCanvasSize({ w: el.clientWidth || 360, h: el.clientHeight || 560 });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [fullscreen]);

  // Measure every node box as rendered. The world layer is scaled, but
  // ResizeObserver reports the unscaled layout size, which is exactly
  // the coordinate space ports and edges live in. Re-observe when the
  // set of nodes changes or the canvas moves into the fullscreen
  // portal; text edits are caught by the observer itself.
  const nodeIdsKey = ws.nodes.map((n) => n.id).join('|');
  useEffect(() => {
    const root = containerRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const ids = new Set(nodeIdsKey ? nodeIdsKey.split('|') : []);
    const stale = Object.keys(measuredRef.current).filter(
      (id) => !ids.has(id)
    );
    if (stale.length > 0) {
      const next = { ...measuredRef.current };
      stale.forEach((id) => delete next[id]);
      measuredRef.current = next;
      setMeasuredHeights(next);
    }
    const observer = new ResizeObserver((entries) => {
      let next = null;
      for (const entry of entries) {
        const id = entry.target.dataset.nodeCard;
        const h = entry.contentRect.height;
        if (!id || !(h > 0)) continue;
        const prev = (next || measuredRef.current)[id];
        if (prev !== undefined && Math.abs(prev - h) < 0.5) continue;
        if (!next) next = { ...measuredRef.current };
        next[id] = h;
      }
      if (next) {
        measuredRef.current = next;
        setMeasuredHeights(next);
      }
    });
    root
      .querySelectorAll('[data-node-card]')
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [fullscreen, nodeIdsKey]);

  const panelStyle = {
    backgroundColor: C.panel,
    border: `1px solid ${C.panelBorder}`,
    color: C.text,
    boxShadow: C.shadow,
    backdropFilter: 'blur(10px)'
  };
  const inputStyle = {
    backgroundColor: C.input,
    border: `1px solid ${C.panelBorder}`,
    color: C.text
  };
  const labelClass = 'block text-[11px] font-black mb-1.5';
  const inputClass =
    'w-full rounded-xl px-3 py-2.5 text-sm font-bold outline-none min-w-0';

  const ToolButton = ({ label, onClick, children, active, disabled, primary }) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`shrink-0 w-9 h-9 min-[420px]:w-10 min-[420px]:h-10 rounded-xl flex items-center justify-center transition active:scale-95 disabled:opacity-35 ${
        primary
          ? 'bg-[#1D4ED8] hover:bg-[#2563EB] text-white shadow-lg shadow-[#1D4ED8]/30'
          : ''
      }`}
      style={
        primary
          ? undefined
          : {
              backgroundColor: active ? '#1D4ED8' : C.input,
              color: active ? '#FFFFFF' : C.text,
              border: `1px solid ${C.panelBorder}`
            }
      }
    >
      {children}
    </button>
  );

  const formatDeadline = (dateStr) => {
    try {
      return new Date(`${dateStr}T12:00:00`).toLocaleDateString(
        'fa-IR-u-ca-persian',
        { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }
      );
    } catch {
      return dateStr;
    }
  };

  const renderNode = (node) => {
    const meta = roadmapTypeMeta(node.type);
    const status = statusMeta(node.status);
    const progress = roadmapNodeProgress(node);
    const Icon = NODE_ICONS[node.icon] || NODE_ICONS[meta.icon];
    const selected = selectedIds.includes(node.id);
    const connectTarget = connectPreview?.targetId === node.id;
    const isMilestone = node.type === 'milestone';
    const pressing = pressingId === node.id;
    const deleteTarget = deleteMenuId === node.id;
    const doneSubs = node.subtasks.filter((s) => s.done).length;
    const height = nodeHeight(node);
    const py = height / 2;
    const caps = roadmapNodeCaps(node.type);
    const showChecklistBox = caps.checklist;
    const shownSubs = showChecklistBox ? node.subtasks.slice(0, 4) : [];
    // The progress bar is the user's choice per node (editor toggle).
    const showBar = caps.progress && node.showProgressBar !== false;
    const showFooter =
      showBar ||
      (showChecklistBox && node.subtasks.length > 0) ||
      (caps.deadline && Boolean(node.deadline)) ||
      (node.type !== 'habit' && node.links.length > 0);
    const linkedHabits =
      node.type === 'habit'
        ? roadmapNodeHabitIds(node).map((id) => ({
            id,
            habit: habitById.get(id) || null
          }))
        : [];
    const customHeight = roadmapNodeCustomHeight(node);
    const toggleSub = (sub) => {
      if (locked) return;
      updateNode(
        node.id,
        {
          subtasks: node.subtasks.map((x) =>
            x.id === sub.id ? { ...x, done: !x.done } : x
          )
        },
        `subs:${node.id}`
      );
    };
    const addSideButton = (side) => (
      <button
        type="button"
        data-ui="true"
        aria-label={
          side === 'in'
            ? t('افزودن گره قبلی', 'Add previous node')
            : t('افزودن گره بعدی', 'Add next node')
        }
        title={
          side === 'in'
            ? t('افزودن گره قبلی', 'Add previous node')
            : t('افزودن گره بعدی', 'Add next node')
        }
        onClick={(e) => {
          e.stopPropagation();
          setPalette({ mode: 'connect', fromId: node.id, side, at: null });
          setPaletteQuery('');
          setDeleteMenuId(null);
        }}
        className="absolute w-7 h-7 min-h-0 rounded-full bg-[#1D4ED8] hover:bg-[#2563EB] text-white flex items-center justify-center shadow-lg shadow-[#1D4ED8]/40 active:scale-90 transition"
        style={
          side === 'in'
            ? { left: -44, top: py - 14, zIndex: 6 }
            : { right: -44, top: py - 14, zIndex: 6 }
        }
      >
        <Plus className="w-4 h-4" />
      </button>
    );
    return (
      <div
        key={node.id}
        data-node-id={node.id}
        data-node-card={node.id}
        role="button"
        tabIndex={0}
        aria-label={`${isEn ? meta.en : meta.fa}: ${node.title || (isEn ? meta.titleEn : meta.titleFa)}`}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            setSelectedIds([node.id]);
            openInspector(node.id);
          }
        }}
        className="absolute select-none cursor-grab active:cursor-grabbing"
        style={{
          left: node.position.x,
          top: node.position.y,
          width: roadmapNodeWidth(node),
          // Height is a floor the user sets by dragging the corner:
          // the box is at least that tall, and taller content grows
          // it further so text is never clipped. The measured height
          // feeds the ports/edges.
          minHeight: customHeight || undefined,
          transition: animating
            ? 'left 0.4s ease, top 0.4s ease'
            : undefined,
          zIndex: selected ? 5 : 2,
          WebkitTouchCallout: 'none'
        }}
      >
        <div
          dir={isEn ? 'ltr' : 'rtl'}
          className="relative w-full rounded-2xl overflow-hidden flex flex-col"
          style={{
            minHeight: customHeight || undefined,
            backgroundColor: C.node,
            color: C.text,
            border: `1.5px solid ${
              deleteTarget
                ? '#EF4444'
                : connectTarget
                ? '#22C55E'
                : selected
                ? node.color
                : C.panelBorder
            }`,
            boxShadow: deleteTarget
              ? `0 0 0 3px rgba(239,68,68,0.35), ${C.shadow}`
              : selected
              ? `0 0 0 3px ${node.color}44, ${C.shadow}`
              : C.shadow,
            opacity: caps.status && node.status === 'paused' ? 0.75 : 1,
            // Holding the node slowly settles it down a touch, so the
            // long-press feels acknowledged before the delete option
            // appears.
            transform: pressing ? 'scale(0.985)' : undefined,
            transition: pressing
              ? 'transform 0.45s ease'
              : 'transform 0.15s ease'
          }}
        >
          <div
            className="absolute top-0 inset-x-0 h-[3px]"
            style={{ backgroundColor: node.color }}
            aria-hidden="true"
          />
          <div className="p-3.5 flex flex-col flex-1 w-full">
            <div className="flex items-center gap-2">
              <span
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: `${node.color}26`, color: node.color }}
              >
                <Icon className="w-5 h-5" />
              </span>
              {caps.status && (
                <span
                  className="ms-auto shrink-0 text-[11px] font-black px-2.5 py-1 rounded-full"
                  style={{
                    backgroundColor: `${status.color}26`,
                    color: status.color
                  }}
                >
                  {isEn ? status.en : status.fa}
                </span>
              )}
            </div>
            {/* Every node type shows its whole title and description —
                no two-line clamp, no ellipsis. The box height is
                measured from the rendered text, so nothing is clipped
                and no dead gap is left above the footer. The milestone
                (هدف اصلی) keeps its slightly larger type. */}
            <div
              dir="auto"
              className="mt-2.5 font-black whitespace-pre-wrap break-words text-start"
              style={{
                fontSize: roadmapNodeTitleFontSize(node),
                lineHeight: `${Math.round(
                  roadmapNodeTitleFontSize(node) * 1.75
                )}px`,
                // A completed main-goal (هدف) title is never struck
                // through or dimmed — it stays exactly as it was; its
                // «تکمیل شده» status pill already shows it is done.
                // Task titles keep the strike.
                textDecoration:
                  caps.status && node.status === 'done' && !isMilestone
                    ? 'line-through'
                    : 'none',
                opacity:
                  caps.status && node.status === 'done' && !isMilestone
                    ? 0.65
                    : 1
              }}
            >
              {node.title || (isEn ? meta.titleEn : meta.titleFa)}
            </div>
            {node.description && (
              <div
                dir="auto"
                className={`font-bold whitespace-pre-wrap break-words text-start ${
                  isMilestone
                    ? 'mt-2 text-[13px] leading-6'
                    : 'mt-1.5 text-xs leading-5'
                }`}
                style={{
                  color: isMilestone ? C.text : C.dim,
                  opacity: isMilestone ? 0.85 : 1
                }}
              >
                {node.description}
              </div>
            )}
            {/* The subtask checklist lives inside the node box itself:
                visible on the canvas and tickable without opening the
                inspector. Adding/editing items stays in the inspector. */}
            {showChecklistBox && node.subtasks.length > 0 && (
              <div className="mt-2.5 space-y-1">
                {shownSubs.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    data-ui="true"
                    disabled={locked}
                    aria-label={`${t('چک‌لیست', 'Checklist')}: ${sub.title}`}
                    aria-pressed={sub.done}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSub(sub);
                    }}
                    className="w-full min-h-[26px] py-[3px] flex items-start gap-2 text-start rounded-lg px-1 -mx-1 transition active:scale-[0.99] disabled:opacity-60"
                  >
                    <span
                      className="w-[18px] h-[18px] mt-[1px] rounded-md border flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: sub.done ? node.color : 'transparent',
                        borderColor: sub.done ? node.color : C.panelBorder,
                        color: '#FFFFFF'
                      }}
                    >
                      {sub.done && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </span>
                    <span
                      dir="auto"
                      className="flex-1 min-w-0 whitespace-pre-wrap break-words text-[13px] font-bold leading-5 text-start"
                      style={{
                        color: sub.done ? C.dim : C.text,
                        textDecoration: sub.done ? 'line-through' : undefined
                      }}
                    >
                      {sub.title}
                    </span>
                  </button>
                ))}
                {node.subtasks.length > shownSubs.length && (
                  <div
                    className="h-[26px] flex items-center ps-[26px] text-[11px] font-black"
                    style={{ color: C.dim }}
                  >
                    +{node.subtasks.length - shownSubs.length}{' '}
                    {t('زیرکار دیگر', 'more subtasks')}
                  </div>
                )}
              </div>
            )}
            {linkedHabits.length > 0 && (
              <div className="mt-2.5">
                {groupLinkedHabits(linkedHabits).map((group, groupIndex) => (
                  <div key={group.kind}>
                    {groupIndex > 0 && (
                      <div
                        aria-hidden="true"
                        className="my-2 h-[2px] rounded-full"
                        style={{ backgroundColor: `${node.color}66` }}
                      />
                    )}
                    <div className="space-y-1.5">
                      {group.items.map(({ id, habit }) => (
                        <div
                          key={id}
                          className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-black"
                          style={{
                            backgroundColor: `${node.color}1F`,
                            color: node.color
                          }}
                        >
                          <Repeat className="w-4 h-4 shrink-0" />
                          <span dir="auto" className="min-w-0 break-words text-start">
                            {habit
                              ? habit.name
                              : t(
                                  'عادت مرتبط حذف شده',
                                  'Linked habit was deleted'
                                )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {showFooter && (
              <div className="mt-auto pt-2.5">
                <div
                  className="flex items-center gap-2 text-[11px] font-bold"
                  style={{ color: C.dim }}
                >
                  {showChecklistBox && node.subtasks.length > 0 && (
                    <span className="tabular-nums">
                      ✓ {doneSubs}/{node.subtasks.length}
                    </span>
                  )}
                  {caps.deadline && node.deadline && (
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {formatDeadline(node.deadline)}
                    </span>
                  )}
                  {node.type !== 'habit' && node.links.length > 0 && (
                    <span className="flex items-center gap-0.5 tabular-nums">
                      <Link2 className="w-3.5 h-3.5" />
                      {node.links.length}
                    </span>
                  )}
                  {showBar && (
                    <span className="ms-auto tabular-nums font-black">
                      {progress}٪
                    </span>
                  )}
                </div>
                {showBar && (
                  <div
                    className="mt-1.5 h-2 rounded-full overflow-hidden"
                    style={{ backgroundColor: `${node.color}26` }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${progress}%`,
                        backgroundColor: node.color
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {/* Input port (physical left) — drag to connect, tap to add before */}
        <div
          data-port="in"
          data-node-id={node.id}
          role="button"
          aria-label={t(
            'پورت ورودی — بکشید تا وصل شود، بزنید تا گره قبلی اضافه شود',
            'Input port — drag to connect, tap to add a previous node'
          )}
          className="absolute w-[18px] h-[18px] rounded-full cursor-crosshair"
          style={{
            left: -9,
            top: py - 9,
            backgroundColor: C.node,
            border: `2.5px solid ${node.color}`,
            zIndex: 6,
            minHeight: 0,
            touchAction: 'none'
          }}
        />
        {/* Output port (physical right) — drag to connect, tap to add next */}
        <div
          data-port="out"
          data-node-id={node.id}
          role="button"
          aria-label={t(
            'پورت خروجی — بکشید تا وصل شود، بزنید تا گره بعدی اضافه شود',
            'Output port — drag to connect, tap to add the next node'
          )}
          className="absolute w-[18px] h-[18px] rounded-full cursor-crosshair"
          style={{
            right: -9,
            top: py - 9,
            backgroundColor: node.color,
            border: `2.5px solid ${C.node}`,
            zIndex: 6,
            minHeight: 0,
            touchAction: 'none'
          }}
        />
        {/* + on both sides: previous node on the left, next on the right */}
        {!locked && addSideButton('in')}
        {!locked && addSideButton('out')}
        {/* Corner handle on the selected box: drag to resize the box
            in both directions — width and height together. */}
        {selected && !locked && (
          <div
            data-resize="true"
            data-node-id={node.id}
            role="slider"
            tabIndex={0}
            aria-label={t(
              'تغییر اندازه باکس — بکشید تا در طول و عرض بزرگ یا کوچک شود',
              'Resize box — drag to resize in both directions'
            )}
            aria-valuemin={ROADMAP_NODE_MIN_W}
            aria-valuemax={ROADMAP_NODE_MAX_W}
            aria-valuenow={roadmapNodeWidth(node)}
            title={t('تغییر اندازه باکس', 'Resize box')}
            onKeyDown={(e) => {
              const dirX =
                e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              const dirY =
                e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
              if (!dirX && !dirY) return;
              e.preventDefault();
              e.stopPropagation();
              updateNode(
                node.id,
                {
                  width: clamp(
                    roadmapNodeWidth(node) + dirX * 16,
                    ROADMAP_NODE_MIN_W,
                    ROADMAP_NODE_MAX_W
                  ),
                  height: clamp(
                    nodeHeight(node) + dirY * 16,
                    ROADMAP_NODE_MIN_H,
                    ROADMAP_NODE_MAX_H
                  )
                },
                `size:${node.id}`
              );
            }}
            className="absolute w-7 h-7 rounded-full flex items-center justify-center cursor-nwse-resize shadow-lg"
            style={{
              right: -12,
              bottom: -12,
              zIndex: 7,
              backgroundColor: node.color,
              color: '#FFFFFF',
              border: `2px solid ${C.node}`,
              touchAction: 'none',
              minHeight: 0
            }}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M11 5 L5 11 M11 9 L9 11"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </div>
        )}
      </div>
    );
  };

  const renderPalette = () => {
    if (!palette) return null;
    const q = paletteQuery.trim().toLowerCase();
    const types = ROADMAP_NODE_TYPES.filter(
      (meta) =>
        !q ||
        meta.fa.includes(q) ||
        meta.en.toLowerCase().includes(q) ||
        meta.descFa.includes(q)
    );
    return (
      <div
        data-ui="true"
        className="absolute z-30 top-[72px] left-3 right-3 sm:right-auto sm:w-[310px] rounded-3xl p-3 max-h-[calc(100%-160px)] overflow-y-auto"
        style={panelStyle}
      >
        <div className="flex items-center justify-between px-1 pb-2">
          <span className="text-sm font-black">
            {palette.mode === 'connect'
              ? palette.side === 'in'
                ? t('گره قبلی چی باشد؟', 'What is the previous node?')
                : t('گره بعدی چی باشد؟', 'What is the next node?')
              : t('افزودن گره', 'Add node')}
          </span>
          <button
            type="button"
            aria-label={t('بستن', 'Close')}
            onClick={() => setPalette(null)}
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ backgroundColor: C.input, color: C.text }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="relative mb-2">
          <Search
            className="w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
            style={{ color: C.dim }}
          />
          <input
            type="text"
            value={paletteQuery}
            onChange={(e) => setPaletteQuery(e.target.value)}
            placeholder={t('جستجوی نوع گره...', 'Search node types...')}
            aria-label={t('جستجوی نوع گره', 'Search node types')}
            className={`${inputClass} ps-9`}
            style={inputStyle}
          />
        </div>
        <div className="space-y-1.5">
          {types.length === 0 && (
            <p className="text-xs font-bold text-center py-4" style={{ color: C.dim }}>
              {t('نوع گرهی پیدا نشد.', 'No node type found.')}
            </p>
          )}
          {types.map((meta) => {
            const Icon = NODE_ICONS[meta.icon];
            return (
              <button
                key={meta.id}
                type="button"
                draggable={!locked}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/roadmap-node-type', meta.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() =>
                  addNode(
                    meta.id,
                    palette.at,
                    palette.mode === 'connect' ? palette.fromId : null,
                    palette.side || 'out'
                  )
                }
                className="w-full flex items-center gap-3 rounded-2xl px-3 py-2.5 text-start transition active:scale-[0.99] cursor-grab"
                style={{
                  backgroundColor: C.input,
                  border: `1px solid ${C.panelBorder}`,
                  color: C.text
                }}
              >
                <span
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: `${meta.color}26`, color: meta.color }}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-black">
                    {isEn ? meta.en : meta.fa}
                  </span>
                  <span
                    className="block text-[11px] font-bold truncate"
                    style={{ color: C.dim }}
                  >
                    {isEn ? meta.descEn : meta.descFa}
                  </span>
                </span>
                <Plus className="w-4 h-4 ms-auto shrink-0" style={{ color: C.dim }} />
              </button>
            );
          })}
        </div>
        <p className="text-[10px] font-bold px-1 pt-2" style={{ color: C.dim }}>
          {t(
            'می‌توانید گره را روی بوم بکشید و رها کنید.',
            'You can also drag a node type onto the canvas.'
          )}
        </p>
      </div>
    );
  };

  const renderInspector = () => {
    const node = inspectorNode;
    if (!node) return null;
    const meta = roadmapTypeMeta(node.type);
    const progress = roadmapNodeProgress(node);
    const caps = roadmapNodeCaps(node.type);
    // Checklist only on task nodes; progress/status only on task and
    // main-goal nodes, both set by hand (never automatic). The bar
    // itself is optional per node via the نمایش نوار پیشرفت toggle.
    const showChecklist = caps.checklist;
    const showProgress = caps.progress;
    const showBar = showProgress && node.showProgressBar !== false;
    const editing = inspectorMode === 'edit';
    const status = statusMeta(node.status);
    const linkedHabitIds =
      node.type === 'habit' ? roadmapNodeHabitIds(node) : [];
    const linkedHabits = linkedHabitIds.map((id) => ({
      id,
      habit: habitById.get(id) || null
    }));
    const showDates = caps.startDate || caps.deadline;
    const setSubtasks = (subtasks) =>
      updateNode(node.id, { subtasks }, `subs:${node.id}`);
    const titleFontSize = roadmapNodeTitleFontSize(node);
    const setTitleFontSize = (next) =>
      updateNode(
        node.id,
        {
          titleFontSize: clamp(
            next,
            ROADMAP_TITLE_FONT_MIN,
            ROADMAP_TITLE_FONT_MAX
          )
        },
        `titleFont:${node.id}`
      );
    // The A−/A+ option beside the title: tap to shrink/grow this box's
    // title font. The box on the canvas follows immediately.
    const renderTitleFontControls = () => (
      <span
        className="flex items-center gap-0.5 shrink-0 rounded-xl px-1 py-0.5"
        style={{
          backgroundColor: C.input,
          border: `1px solid ${C.panelBorder}`,
          color: C.dim
        }}
      >
        <Type className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <button
          type="button"
          disabled={locked || titleFontSize <= ROADMAP_TITLE_FONT_MIN}
          aria-label={t(
            'کوچک کردن اندازه فونت عنوان',
            'Make the title font smaller'
          )}
          title={t('فونت کوچک‌تر', 'Smaller font')}
          onClick={() => setTitleFontSize(titleFontSize - 1)}
          className="w-7 h-7 min-h-0 rounded-lg flex items-center justify-center text-[11px] font-black disabled:opacity-35"
          style={{ color: C.text }}
        >
          <span dir="ltr">A−</span>
        </button>
        <span
          className="min-w-6 text-center text-[11px] font-black tabular-nums"
          aria-label={t(
            `اندازه فونت عنوان ${titleFontSize}`,
            `Title font size ${titleFontSize}`
          )}
        >
          {isEn ? titleFontSize : titleFontSize.toLocaleString('fa-IR')}
        </span>
        <button
          type="button"
          disabled={locked || titleFontSize >= ROADMAP_TITLE_FONT_MAX}
          aria-label={t(
            'بزرگ کردن اندازه فونت عنوان',
            'Make the title font bigger'
          )}
          title={t('فونت بزرگ‌تر', 'Bigger font')}
          onClick={() => setTitleFontSize(titleFontSize + 1)}
          className="w-7 h-7 min-h-0 rounded-lg flex items-center justify-center text-[15px] font-black disabled:opacity-35"
          style={{ color: C.text }}
        >
          <span dir="ltr">A+</span>
        </button>
      </span>
    );
    const moveSubtask = (index, dir) => {
      const target = index + dir;
      if (target < 0 || target >= node.subtasks.length) return;
      const next = [...node.subtasks];
      [next[index], next[target]] = [next[target], next[index]];
      setSubtasks(next);
    };
    return (
      <div
        data-ui="true"
        className={`absolute z-30 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-3xl overflow-y-auto ${
          editing ? 'max-h-[88%]' : 'max-h-[82%]'
        }`}
        style={{ ...panelStyle, width: 'min(92%, 380px)' }}
      >
        <div
          className="sticky top-0 z-10 flex items-center gap-2 px-4 py-3"
          style={{
            backgroundColor: C.panel,
            borderBottom: `1px solid ${C.panelBorder}`
          }}
        >
          <span
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: `${node.color}26`, color: node.color }}
          >
            {(() => {
              const Icon = NODE_ICONS[node.icon] || NODE_ICONS[meta.icon];
              return <Icon className="w-[18px] h-[18px]" />;
            })()}
          </span>
          <span className="text-sm font-black truncate">
            {editing
              ? t('ویرایش گره', 'Edit node')
              : isEn
              ? meta.en
              : meta.fa}
          </span>
          {showBar && (
            <span className="text-[11px] font-black tabular-nums" style={{ color: node.color }}>
              {progress}٪
            </span>
          )}
          <span className="ms-auto flex items-center gap-1.5 shrink-0">
            {editing ? (
              <button
                type="button"
                aria-label={t('تمام — بازگشت به جزئیات', 'Done — back to details')}
                title={t('تمام', 'Done')}
                onClick={() => {
                  setInspectorMode('view');
                  setHabitPickerOpen(false);
                }}
                className="w-8 h-8 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center"
              >
                <Check className="w-4 h-4 stroke-[3]" />
              </button>
            ) : (
              <button
                type="button"
                aria-label={t('ویرایش گره', 'Edit node')}
                title={t('ویرایش', 'Edit')}
                disabled={locked}
                onClick={() => setInspectorMode('edit')}
                className="w-8 h-8 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center disabled:opacity-40"
              >
                <Pencil className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              aria-label={t('بستن جزئیات', 'Close details')}
              onClick={() => setInspectorId(null)}
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ backgroundColor: C.input, color: C.text }}
            >
              <X className="w-4 h-4" />
            </button>
          </span>
        </div>

        {!editing ? (
          /* Minimal details: just what the node is. Editing lives
             behind the pencil in the header. */
          <div className="p-4 space-y-3">
            <div>
              <div className="flex items-start gap-2">
                <div
                  className="flex-1 min-w-0 font-black whitespace-pre-wrap break-words"
                  style={{
                    fontSize: titleFontSize,
                    lineHeight: `${Math.round(titleFontSize * 1.75)}px`,
                    // A completed goal title stays normal here too —
                    // never struck through.
                    textDecoration: 'none'
                  }}
                >
                  {node.title || (isEn ? meta.titleEn : meta.titleFa)}
                </div>
                {renderTitleFontControls()}
              </div>
              {node.description && (
                <div
                  className="mt-1 text-[13px] font-bold leading-6 whitespace-pre-wrap break-words"
                  style={{ color: C.dim }}
                >
                  {node.description}
                </div>
              )}
            </div>
            {(caps.status ||
              showBar ||
              (caps.deadline && node.deadline) ||
              (caps.startDate && node.startDate) ||
              (caps.priority && node.priority !== 'normal')) && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-black">
                {caps.status && (
                  <span
                    className="px-2.5 py-1 rounded-full"
                    style={{
                      backgroundColor: `${status.color}26`,
                      color: status.color
                    }}
                  >
                    {isEn ? status.en : status.fa}
                  </span>
                )}
                {showBar && (
                  <span
                    className="px-2.5 py-1 rounded-full tabular-nums"
                    style={{
                      backgroundColor: `${node.color}26`,
                      color: node.color
                    }}
                  >
                    {progress}٪
                  </span>
                )}
                {caps.startDate && node.startDate && (
                  <span
                    className="px-2.5 py-1 rounded-full flex items-center gap-1"
                    style={{ backgroundColor: C.input, color: C.dim }}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    {formatDeadline(node.startDate)}
                  </span>
                )}
                {caps.deadline && node.deadline && (
                  <span
                    className="px-2.5 py-1 rounded-full flex items-center gap-1"
                    style={{ backgroundColor: C.input, color: C.dim }}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    {formatDeadline(node.deadline)}
                  </span>
                )}
                {caps.priority && node.priority !== 'normal' && (
                  <span
                    className="px-2.5 py-1 rounded-full"
                    style={{ backgroundColor: C.input, color: C.dim }}
                  >
                    {t('اولویت', 'Priority')}{' '}
                    {isEn
                      ? PRIORITIES.find((x) => x.id === node.priority)?.en
                      : PRIORITIES.find((x) => x.id === node.priority)?.fa}
                  </span>
                )}
              </div>
            )}
            {node.type === 'habit' && (
              <button
                type="button"
                disabled={locked}
                aria-label={t(
                  'انتخاب عادت از عادت‌های برنامه',
                  'Choose habits from the app habits'
                )}
                onClick={() => {
                  setInspectorMode('edit');
                  setHabitPickerOpen(true);
                }}
                className="w-full rounded-xl px-3 py-2.5 text-[13px] font-black text-start transition active:scale-[0.99] disabled:opacity-50"
                style={{
                  backgroundColor: `${node.color}1F`,
                  color: node.color
                }}
              >
                {linkedHabits.length > 0 ? (
                  <span className="block">
                    {groupLinkedHabits(linkedHabits).map(
                      (group, groupIndex) => (
                        <span key={group.kind} className="block">
                          {groupIndex > 0 && (
                            <span
                              aria-hidden="true"
                              className="my-2 block h-[2px] rounded-full"
                              style={{ backgroundColor: `${node.color}66` }}
                            />
                          )}
                          <span className="block space-y-1.5">
                            {group.items.map(({ id, habit }) => (
                              <span
                                key={id}
                                className="flex items-center gap-2"
                              >
                                <Repeat className="w-4 h-4 shrink-0" />
                                <span className="flex-1 min-w-0 break-words">
                                  {habit
                                    ? habit.name
                                    : t(
                                        'عادت مرتبط حذف شده',
                                        'Linked habit was deleted'
                                      )}
                                </span>
                              </span>
                            ))}
                          </span>
                        </span>
                      )
                    )}
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <Repeat className="w-4 h-4 shrink-0" />
                    <span className="flex-1 min-w-0 break-words">
                      {t(
                        'انتخاب عادت از عادت‌های برنامه',
                        'Choose habits from the app habits'
                      )}
                    </span>
                    <Pencil className="w-3.5 h-3.5 shrink-0" />
                  </span>
                )}
              </button>
            )}
            {showChecklist && node.subtasks.length > 0 && (
              <div className="space-y-1">
                {node.subtasks.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    disabled={locked}
                    aria-label={`${t('چک‌لیست', 'Checklist')}: ${sub.title}`}
                    aria-pressed={sub.done}
                    onClick={() =>
                      setSubtasks(
                        node.subtasks.map((x) =>
                          x.id === sub.id ? { ...x, done: !x.done } : x
                        )
                      )
                    }
                    className="w-full min-h-[28px] flex items-start gap-2 text-start rounded-lg px-1 py-[3px] transition active:scale-[0.99] disabled:opacity-60"
                  >
                    <span
                      className="w-[18px] h-[18px] mt-[1px] rounded-md border flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: sub.done ? node.color : 'transparent',
                        borderColor: sub.done ? node.color : C.panelBorder,
                        color: '#FFFFFF'
                      }}
                    >
                      {sub.done && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </span>
                    <span
                      className="flex-1 min-w-0 whitespace-pre-wrap break-words text-[13px] font-bold leading-5"
                      style={{
                        color: sub.done ? C.dim : C.text,
                        textDecoration: sub.done ? 'line-through' : undefined
                      }}
                    >
                      {sub.title}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {node.type !== 'habit' && node.links.length > 0 && (
              <div className="space-y-1.5">
                {node.links.map((link) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold truncate"
                    style={{ ...inputStyle, color: '#60A5FA' }}
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span dir="ltr" className="truncate">
                      {link.label || link.url}
                    </span>
                  </a>
                ))}
              </div>
            )}
            {node.notes && (
              <p
                className="text-xs font-bold leading-6 whitespace-pre-wrap break-words"
                style={{ color: C.dim }}
              >
                {node.notes}
              </p>
            )}
          </div>
        ) : (
        <div className="p-4 space-y-4">
          {locked && (
            <p
              className="text-xs font-black rounded-xl px-3 py-2.5 flex items-center gap-2"
              style={{ backgroundColor: '#F59E0B26', color: '#F59E0B' }}
            >
              <Lock className="w-4 h-4" />
              {t('بوم قفل است؛ برای ویرایش قفل را باز کنید.', 'Canvas is locked; unlock to edit.')}
            </p>
          )}

          <div>
            <div className="flex items-center justify-between gap-2">
              <label className={labelClass} style={{ color: C.dim }} htmlFor="rm-node-title">
                {t('عنوان', 'Title')}
              </label>
              {renderTitleFontControls()}
            </div>
            {/* A wrapping textarea, not a one-line input, so a long
                title is fully visible instead of scrolling out of
                sight — especially on the milestone node. */}
            <textarea
              id="rm-node-title"
              value={node.title}
              maxLength={200}
              rows={clamp(wrappedLineCount(node.title, 34), 1, 6)}
              onChange={(e) =>
                updateNode(node.id, { title: e.target.value }, `title:${node.id}`)
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
              }}
              placeholder={isEn ? meta.titleEn : meta.titleFa}
              className={`${inputClass} resize-none break-words`}
              style={{
                ...inputStyle,
                fontSize: titleFontSize,
                lineHeight: `${Math.round(titleFontSize * 1.75)}px`
              }}
            />
          </div>

          <div>
            <label className={labelClass} style={{ color: C.dim }} htmlFor="rm-node-desc">
              {node.type === 'milestone'
                ? t('هدف اصلی', 'Main goal')
                : t('توضیحات', 'Description')}
            </label>
            <textarea
              id="rm-node-desc"
              value={node.description}
              maxLength={2000}
              rows={clamp(wrappedLineCount(node.description, 38), 3, 10)}
              onChange={(e) =>
                updateNode(
                  node.id,
                  { description: e.target.value },
                  `desc:${node.id}`
                )
              }
              placeholder={
                node.type === 'milestone'
                  ? t('هدف اصلی این نقشه راه...', 'The main goal of this roadmap...')
                  : t('توضیح کامل این مرحله...', 'Full description of this step...')
              }
              className={`${inputClass} resize-none leading-6 break-words`}
              style={inputStyle}
            />
          </div>

          <div
            className={`grid gap-2 ${
              caps.priority ? 'grid-cols-2' : 'grid-cols-1'
            }`}
          >
            <div>
              <label className={labelClass} style={{ color: C.dim }} htmlFor="rm-node-type">
                {t('نوع گره', 'Node type')}
              </label>
              <select
                id="rm-node-type"
                value={node.type}
                onChange={(e) => {
                  const nextMeta = roadmapTypeMeta(e.target.value);
                  updateNode(node.id, {
                    type: nextMeta.id,
                    icon: nextMeta.icon,
                    color: nextMeta.color
                  });
                }}
                className={inputClass}
                style={inputStyle}
              >
                {ROADMAP_NODE_TYPES.map((x) => (
                  <option key={x.id} value={x.id}>
                    {isEn ? x.en : x.fa}
                  </option>
                ))}
              </select>
            </div>
            {caps.priority && (
            <div>
              <span className={labelClass} style={{ color: C.dim }}>
                {t('اولویت', 'Priority')}
              </span>
              <div className="flex gap-1">
                {PRIORITIES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-label={`${t('اولویت', 'Priority')}: ${isEn ? p.en : p.fa}`}
                    onClick={() => updateNode(node.id, { priority: p.id })}
                    className="flex-1 rounded-xl px-1 py-2.5 text-[11px] font-black transition"
                    style={{
                      backgroundColor:
                        node.priority === p.id ? `${p.color}33` : C.input,
                      color: node.priority === p.id ? p.color : C.dim,
                      border: `1px solid ${node.priority === p.id ? p.color : C.panelBorder}`
                    }}
                  >
                    {isEn ? p.en : p.fa}
                  </button>
                ))}
              </div>
            </div>
            )}
          </div>

          {caps.status && (
          <div>
            <span className={labelClass} style={{ color: C.dim }}>
              {t('وضعیت پیشرفت', 'Status')}
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {ROADMAP_STATUSES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  disabled={locked}
                  onClick={() => updateNode(node.id, { status: s.id })}
                  className="rounded-xl px-2 py-2.5 text-xs font-black transition flex items-center justify-center gap-1.5 disabled:opacity-60"
                  style={{
                    backgroundColor:
                      node.status === s.id ? `${s.color}33` : C.input,
                    color: node.status === s.id ? s.color : C.dim,
                    border: `1px solid ${node.status === s.id ? s.color : C.panelBorder}`
                  }}
                >
                  <CircleDot className="w-3.5 h-3.5" />
                  {isEn ? s.en : s.fa}
                </button>
              ))}
            </div>
          </div>
          )}

          {showProgress && (
          <div>
            <span className={labelClass} style={{ color: C.dim }}>
              {t('درصد پیشرفت', 'Progress')} — {progress}٪
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={progress}
              disabled={locked}
              aria-label={t('درصد پیشرفت', 'Progress percent')}
              onChange={(e) =>
                updateNode(
                  node.id,
                  { progress: Number(e.target.value) },
                  `progress:${node.id}`
                )
              }
              className="w-full"
              style={{ accentColor: node.color }}
            />
            <button
              type="button"
              disabled={locked}
              aria-pressed={node.showProgressBar !== false}
              aria-label={t('نمایش نوار پیشرفت', 'Show progress bar')}
              onClick={() =>
                updateNode(node.id, {
                  showProgressBar: node.showProgressBar === false
                })
              }
              className="mt-1.5 w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[13px] font-black transition active:scale-[0.99] disabled:opacity-50"
              style={inputStyle}
            >
              <span>{t('نمایش نوار پیشرفت', 'Show progress bar')}</span>
              <span
                aria-hidden="true"
                className="relative w-11 h-6 rounded-full shrink-0 transition-colors"
                style={{
                  backgroundColor:
                    node.showProgressBar !== false
                      ? node.color
                      : C.panelBorder
                }}
              >
                <span
                  className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all"
                  style={{
                    insetInlineStart:
                      node.showProgressBar !== false ? 22 : 2
                  }}
                />
              </span>
            </button>
          </div>
          )}

          {showChecklist && (
          <div>
            <span className={labelClass} style={{ color: C.dim }}>
              {t('چک‌لیست زیرکارها', 'Subtasks')}
            </span>
            <div className="space-y-1.5">
              {node.subtasks.map((sub, subIndex) => (
                <div key={sub.id} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={t('انجام شد', 'Mark done')}
                    onClick={() =>
                      setSubtasks(
                        node.subtasks.map((s) =>
                          s.id === sub.id ? { ...s, done: !s.done } : s
                        )
                      )
                    }
                    className="w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition"
                    style={{
                      backgroundColor: sub.done ? node.color : C.input,
                      borderColor: sub.done ? node.color : C.panelBorder,
                      color: '#FFFFFF'
                    }}
                  >
                    {sub.done && <Check className="w-4 h-4 stroke-[3]" />}
                  </button>
                  <input
                    type="text"
                    value={sub.title}
                    maxLength={300}
                    aria-label={t('عنوان زیرکار', 'Subtask title')}
                    onChange={(e) =>
                      setSubtasks(
                        node.subtasks.map((s) =>
                          s.id === sub.id
                            ? { ...s, title: e.target.value }
                            : s
                        )
                      )
                    }
                    className="flex-1 min-w-0 rounded-lg px-2.5 py-2 text-sm font-bold outline-none"
                    style={{
                      ...inputStyle,
                      textDecoration: sub.done ? 'line-through' : undefined,
                      opacity: sub.done ? 0.6 : 1
                    }}
                  />
                  <span className="flex shrink-0">
                    <button
                      type="button"
                      aria-label={`${t('بالا بردن زیرکار', 'Move subtask up')}: ${sub.title}`}
                      title={t('بالا بردن', 'Move up')}
                      disabled={subIndex === 0}
                      onClick={() => moveSubtask(subIndex, -1)}
                      className="w-7 h-8 rounded-lg flex items-center justify-center transition active:scale-90 disabled:opacity-25"
                      style={{ color: C.dim }}
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`${t('پایین آوردن زیرکار', 'Move subtask down')}: ${sub.title}`}
                      title={t('پایین آوردن', 'Move down')}
                      disabled={subIndex === node.subtasks.length - 1}
                      onClick={() => moveSubtask(subIndex, 1)}
                      className="w-7 h-8 rounded-lg flex items-center justify-center transition active:scale-90 disabled:opacity-25"
                      style={{ color: C.dim }}
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </span>
                  <button
                    type="button"
                    aria-label={t('حذف زیرکار', 'Delete subtask')}
                    onClick={() =>
                      setSubtasks(node.subtasks.filter((s) => s.id !== sub.id))
                    }
                    className="p-1.5 shrink-0"
                    style={{ color: C.dim }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <form
                className="flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const title = newSubtask.trim();
                  if (!title) return;
                  setSubtasks([
                    ...node.subtasks,
                    { id: newRoadmapNodeId('sub'), title, done: false }
                  ]);
                  setNewSubtask('');
                }}
              >
                <input
                  type="text"
                  value={newSubtask}
                  onChange={(e) => setNewSubtask(e.target.value)}
                  placeholder={t('زیرکار جدید...', 'New subtask...')}
                  aria-label={t('زیرکار جدید', 'New subtask')}
                  className="flex-1 min-w-0 rounded-lg px-2.5 py-2 text-sm font-bold outline-none"
                  style={inputStyle}
                />
                <button
                  type="submit"
                  aria-label={t('افزودن زیرکار', 'Add subtask')}
                  className="w-10 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
          )}

          {showDates && (
          <div
            className={`grid gap-2 ${
              caps.startDate && caps.deadline
                ? 'grid-cols-2'
                : 'grid-cols-1'
            }`}
          >
            {caps.startDate && (
            <div>
              <label className={labelClass} style={{ color: C.dim }} htmlFor="rm-node-start">
                {t('تاریخ شروع', 'Start date')}
              </label>
              <input
                id="rm-node-start"
                type="date"
                value={node.startDate}
                onChange={(e) =>
                  updateNode(node.id, { startDate: e.target.value })
                }
                className={`${inputClass} setlifest-date`}
                style={inputStyle}
              />
              {node.startDate && (
                <p dir="rtl" className="mt-1.5 text-[11px] font-black text-[#93C5FD] text-start">
                  {formatDeadline(node.startDate)}
                </p>
              )}
            </div>
            )}
            {caps.deadline && (
            <div>
              <label className={labelClass} style={{ color: C.dim }} htmlFor="rm-node-deadline">
                {t('ددلاین', 'Deadline')}
              </label>
              <input
                id="rm-node-deadline"
                type="date"
                value={node.deadline}
                onChange={(e) =>
                  updateNode(node.id, { deadline: e.target.value })
                }
                className={`${inputClass} setlifest-date`}
                style={inputStyle}
              />
              {node.deadline && (
                <p dir="rtl" className="mt-1.5 text-[11px] font-black text-[#93C5FD] text-start">
                  {formatDeadline(node.deadline)}
                </p>
              )}
            </div>
            )}
          </div>
          )}

          <div>
            <span className={labelClass} style={{ color: C.dim }}>
              {t('آیکون', 'Icon')}
            </span>
            <div className="grid grid-cols-9 gap-1">
              {Object.entries(NODE_ICONS).map(([name, Icon]) => (
                <button
                  key={name}
                  type="button"
                  aria-label={`${t('آیکون', 'Icon')} ${name}`}
                  onClick={() => updateNode(node.id, { icon: name })}
                  className="aspect-square rounded-lg flex items-center justify-center transition"
                  style={{
                    backgroundColor:
                      node.icon === name ? `${node.color}33` : C.input,
                    color: node.icon === name ? node.color : C.dim,
                    border: `1px solid ${node.icon === name ? node.color : C.panelBorder}`
                  }}
                >
                  <Icon className="w-4 h-4" />
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className={labelClass} style={{ color: C.dim }}>
              {t('رنگ گره', 'Node color')}
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {COLOR_SWATCHES.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`${t('رنگ', 'Color')} ${color}`}
                  onClick={() => updateNode(node.id, { color })}
                  className="w-8 h-8 rounded-full transition active:scale-90"
                  style={{
                    backgroundColor: color,
                    border:
                      node.color === color
                        ? `3px solid ${C.text}`
                        : `1px solid ${C.panelBorder}`
                  }}
                />
              ))}
              <input
                type="color"
                value={node.color}
                aria-label={t('رنگ دلخواه', 'Custom color')}
                onChange={(e) =>
                  updateNode(node.id, { color: e.target.value }, `color:${node.id}`)
                }
                className="setlifest-color w-8 h-8 rounded-full cursor-pointer shrink-0"
              />
            </div>
          </div>

          {node.type === 'habit' ? (
            /* A habit node's "links" are real habits from the app:
               tap to pick any number of them from the habits section. */
            <div id="rm-habit-picker">
              <span className={labelClass} style={{ color: C.dim }}>
                {t('عادت‌های مرتبط', 'Linked habits')}
                {linkedHabitIds.length > 0 &&
                  ` — ${linkedHabitIds.length} ${t('عادت', 'selected')}`}
              </span>
              <button
                type="button"
                disabled={locked}
                aria-expanded={habitPickerOpen}
                aria-label={t(
                  'انتخاب عادت از عادت‌های برنامه',
                  'Choose habits from the app habits'
                )}
                onClick={() => setHabitPickerOpen((v) => !v)}
                className="w-full flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-black text-start transition active:scale-[0.99] disabled:opacity-50"
                style={inputStyle}
              >
                <Repeat
                  className="w-4 h-4 shrink-0"
                  style={{ color: node.color }}
                />
                <span className="flex-1 min-w-0 break-words">
                  {linkedHabits.length > 0 ? (
                    <span className="block">
                      {groupLinkedHabits(linkedHabits).map(
                        (group, groupIndex) => (
                          <span key={group.kind} className="block">
                            {groupIndex > 0 && (
                              <span
                                aria-hidden="true"
                                className="my-1.5 block h-[2px] rounded-full"
                                style={{
                                  backgroundColor: `${node.color}66`
                                }}
                              />
                            )}
                            <span className="block">
                              {group.items
                                .map(({ habit }) =>
                                  habit
                                    ? habit.name
                                    : t(
                                        'عادت مرتبط حذف شده',
                                        'Linked habit was deleted'
                                      )
                                )
                                .join(isEn ? ', ' : '، ')}
                            </span>
                          </span>
                        )
                      )}
                    </span>
                  ) : (
                    t(
                      'انتخاب عادت از عادت‌های برنامه',
                      'Choose habits from the app habits'
                    )
                  )}
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 transition ${
                    habitPickerOpen ? 'rotate-180' : ''
                  }`}
                  style={{ color: C.dim }}
                />
              </button>
              {habitPickerOpen && (
                <div
                  className="mt-1.5 rounded-xl p-1.5 space-y-1 max-h-[240px] overflow-y-auto"
                  style={{
                    backgroundColor: C.input,
                    border: `1px solid ${C.panelBorder}`
                  }}
                >
                  {habitList.length === 0 && (
                    <p
                      className="text-xs font-bold text-center py-3 px-2 leading-6"
                      style={{ color: C.dim }}
                    >
                      {t(
                        'عادتی در برنامه نیست؛ اول از بخش عادت‌ها یکی بساز.',
                        'No habits in the app yet; create one in the habits section first.'
                      )}
                    </p>
                  )}
                  {[
                    ['good', t('عادت‌های خوب', 'Good habits')],
                    ['bad', t('عادت‌های بد', 'Bad habits')]
                  ].map(([kind, label]) => {
                    const group = habitList.filter((h) => h.kind === kind);
                    if (group.length === 0) return null;
                    const separated =
                      kind === 'bad' &&
                      habitList.some((h) => h.kind === 'good');
                    return (
                      <div
                        key={kind}
                        className={
                          separated ? 'mt-1.5 pt-1.5 border-t-2' : undefined
                        }
                        style={
                          separated
                            ? { borderColor: `${node.color}66` }
                            : undefined
                        }
                      >
                        <div
                          className="px-2 pt-1.5 pb-1 text-[10px] font-black"
                          style={{ color: C.dim }}
                        >
                          {label}
                        </div>
                        {group.map((habit) => {
                          const active = linkedHabitIds.includes(habit.id);
                          return (
                            <button
                              key={habit.id}
                              type="button"
                              aria-pressed={active}
                              aria-label={`${t('انتخاب عادت', 'Choose habit')}: ${habit.name}`}
                              onClick={() => {
                                // Toggle: any number of habits can be
                                // linked to this one node; the picker
                                // stays open for the next pick.
                                const nextIds = active
                                  ? linkedHabitIds.filter(
                                      (id) => id !== habit.id
                                    )
                                  : [...linkedHabitIds, habit.id];
                                updateNode(node.id, {
                                  habitIds: nextIds,
                                  habitId: nextIds[0] || '',
                                  title:
                                    !active &&
                                    linkedHabitIds.length === 0 &&
                                    (!node.title ||
                                      node.title === meta.titleFa ||
                                      node.title === meta.titleEn)
                                      ? habit.name
                                      : node.title
                                });
                              }}
                              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-black text-start transition active:scale-[0.99]"
                              style={{
                                backgroundColor: active
                                  ? `${node.color}26`
                                  : 'transparent',
                                color: active ? node.color : C.text
                              }}
                            >
                              <Repeat className="w-4 h-4 shrink-0" />
                              <span className="flex-1 min-w-0 break-words">
                                {habit.name}
                              </span>
                              {active && (
                                <Check className="w-4 h-4 shrink-0 stroke-[3]" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                  {linkedHabitIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateNode(node.id, { habitIds: [], habitId: '' })
                      }
                      className="w-full rounded-lg px-2.5 py-2 text-xs font-black text-red-500 transition active:scale-[0.99]"
                    >
                      {t('حذف همه عادت‌های مرتبط', 'Remove all linked habits')}
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
          <div>
            <span className={labelClass} style={{ color: C.dim }}>
              {t('لینک‌های مرتبط', 'Links')}
            </span>
            <div className="space-y-1.5">
              {node.links.map((link) => (
                <div key={link.id} className="flex items-center gap-2">
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 min-w-0 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold truncate"
                    style={{ ...inputStyle, color: '#60A5FA' }}
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span dir="ltr" className="truncate">
                      {link.label || link.url}
                    </span>
                  </a>
                  <button
                    type="button"
                    aria-label={t('حذف لینک', 'Delete link')}
                    onClick={() =>
                      updateNode(node.id, {
                        links: node.links.filter((l) => l.id !== link.id)
                      })
                    }
                    className="p-1.5 shrink-0"
                    style={{ color: C.dim }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <form
                className="flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  let url = newLink.trim();
                  if (!url) return;
                  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
                  try {
                    new URL(url);
                  } catch {
                    showNotice(t('لینک معتبر نیست.', 'That link is not valid.'));
                    return;
                  }
                  updateNode(node.id, {
                    links: [
                      ...node.links,
                      { id: newRoadmapNodeId('link'), url, label: '' }
                    ]
                  });
                  setNewLink('');
                }}
              >
                <input
                  type="text"
                  dir="ltr"
                  value={newLink}
                  onChange={(e) => setNewLink(e.target.value)}
                  placeholder="https://..."
                  aria-label={t('لینک جدید', 'New link')}
                  className="flex-1 min-w-0 rounded-lg px-2.5 py-2 text-sm font-bold outline-none"
                  style={inputStyle}
                />
                <button
                  type="submit"
                  aria-label={t('افزودن لینک', 'Add link')}
                  className="w-10 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
          )}

          <div>
            <label className={labelClass} style={{ color: C.dim }} htmlFor="rm-node-notes">
              {t('یادداشت', 'Notes')}
            </label>
            <textarea
              id="rm-node-notes"
              value={node.notes}
              maxLength={4000}
              rows={3}
              onChange={(e) =>
                updateNode(node.id, { notes: e.target.value }, `notes:${node.id}`)
              }
              placeholder={t('یادداشت آزاد...', 'Free notes...')}
              className={`${inputClass} resize-none`}
              style={inputStyle}
            />
          </div>

          <div className="flex gap-2 pb-1">
            <button
              type="button"
              disabled={locked}
              onClick={() => duplicateSelection([node.id])}
              className="flex-1 rounded-xl px-3 py-3 text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-40"
              style={{
                backgroundColor: C.input,
                color: C.text,
                border: `1px solid ${C.panelBorder}`
              }}
            >
              <Copy className="w-4 h-4" />
              {t('کپی گره', 'Duplicate')}
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => deleteSelection([node.id])}
              className="flex-1 rounded-xl px-3 py-3 text-xs font-black flex items-center justify-center gap-1.5 bg-red-600/15 text-red-500 border border-red-500/30 disabled:opacity-40"
            >
              <Trash2 className="w-4 h-4" />
              {t('حذف گره', 'Delete node')}
            </button>
          </div>
        </div>
        )}
      </div>
    );
  };

  const canvas = (
    <div
      ref={containerRef}
      dir={isEn ? 'ltr' : 'rtl'}
      role="application"
      aria-label={t('بوم نقشه راه', 'Roadmap canvas')}
      className={`relative overflow-hidden select-none ${
        fullscreen
          ? 'fixed inset-0 z-[120] h-dvh w-full'
          : 'rounded-[26px] h-[calc(100dvh-218px)] min-h-[540px]'
      }`}
      style={{
        backgroundColor: C.bg,
        color: C.text,
        border: fullscreen ? undefined : `1px solid ${C.panelBorder}`,
        backgroundImage: `radial-gradient(circle, ${C.dot} 1.3px, transparent 1.4px)`,
        backgroundSize: `${clamp(24 * viewport.zoom, 14, 48)}px ${clamp(24 * viewport.zoom, 14, 48)}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
        touchAction: 'none'
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => {
        // A long-press on a node is our delete gesture; keep the
        // browser's own context menu / callout out of the way.
        if (
          e.target.closest('[data-node-id]') &&
          !e.target.closest('input, textarea, select')
        )
          e.preventDefault();
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('text/roadmap-node-type')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const type = e.dataTransfer.getData('text/roadmap-node-type');
        if (!type) return;
        e.preventDefault();
        const world = screenToWorld(e.clientX, e.clientY);
        addNode(type, {
          x: world.x - ROADMAP_NODE_W / 2,
          y: world.y - ROADMAP_NODE_H / 2
        });
      }}
    >
      <style>{`
        @keyframes rm-delete-pop {
          from { opacity: 0; transform: translate(-50%, -92%) scale(0.9); }
          to { opacity: 1; transform: translate(-50%, -100%) scale(1); }
        }
        .rm-delete-pop { animation: rm-delete-pop 0.18s ease-out; }
        @media (prefers-reduced-motion: reduce) {
          .rm-delete-pop { animation: none; }
        }
      `}</style>

      {/* World layer */}
      <div
        dir="ltr"
        className="absolute left-0 top-0 w-full h-full"
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
          transformOrigin: '0 0',
          transition: animating ? 'transform 0.38s ease' : undefined
        }}
      >
        <svg
          className="absolute left-0 top-0 overflow-visible"
          width="1"
          height="1"
        >
          {ws.edges.map((edge) => {
            const source = ws.nodes.find((n) => n.id === edge.source);
            const target = ws.nodes.find((n) => n.id === edge.target);
            if (!source || !target) return null;
            const { d } = edgePath(source, target);
            const flowing =
              roadmapNodeCaps(source.type).status &&
              source.status === 'doing';
            const selected = selectedEdgeId === edge.id;
            return (
              <g key={edge.id}>
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={30}
                  role="button"
                  tabIndex={0}
                  aria-label={t(
                    'اتصال — یک بار بزنید تا گزینه حذف بیاید',
                    'Connection — tap once for the delete option'
                  )}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedEdgeId(edge.id);
                      setSelectedIds([]);
                    } else if (
                      (e.key === 'Delete' || e.key === 'Backspace') &&
                      !locked
                    ) {
                      e.preventDefault();
                      commit(
                        wsRef.current.nodes,
                        wsRef.current.edges.filter((x) => x.id !== edge.id)
                      );
                      setSelectedEdgeId(null);
                    }
                  }}
                  style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                  onPointerDown={(e) => {
                    // One tap on the rope immediately brings up its
                    // delete option (the selected-edge panel).
                    e.stopPropagation();
                    setSelectedEdgeId(edge.id);
                    setSelectedIds([]);
                    setDeleteMenuId(null);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedEdgeId(edge.id);
                    setSelectedIds([]);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (!locked) {
                      commit(
                        wsRef.current.nodes,
                        wsRef.current.edges.filter((x) => x.id !== edge.id)
                      );
                      setSelectedEdgeId(null);
                    }
                  }}
                >
                  <title>
                    {t(
                      'یک بار بزنید: حذف یا برچسب اتصال',
                      'Tap once: delete or label the connection'
                    )}
                  </title>
                </path>
                <path
                  d={d}
                  fill="none"
                  stroke={selected ? '#3B82F6' : flowing ? source.color : C.edge}
                  strokeWidth={selected ? 4 : 2.5}
                  style={{ pointerEvents: 'none' }}
                />
                <circle
                  cx={target.position.x}
                  cy={target.position.y + portYOf(target)}
                  r={4}
                  fill={selected ? '#3B82F6' : C.edge}
                  style={{ pointerEvents: 'none' }}
                />
              </g>
            );
          })}
          {connectPreview &&
            (() => {
              const from = ws.nodes.find((n) => n.id === connectPreview.fromId);
              if (!from) return null;
              const startX =
                connectPreview.fromPort === 'out'
                  ? from.position.x + roadmapNodeWidth(from)
                  : from.position.x;
              const startY = from.position.y + portYOf(from);
              const bend = Math.max(
                56,
                Math.abs(connectPreview.x - startX) / 2
              );
              const dirSign = connectPreview.fromPort === 'out' ? 1 : -1;
              return (
                <path
                  d={`M ${startX} ${startY} C ${startX + bend * dirSign} ${startY}, ${connectPreview.x - bend * dirSign} ${connectPreview.y}, ${connectPreview.x} ${connectPreview.y}`}
                  fill="none"
                  stroke="#22C55E"
                  strokeWidth={2.5}
                  style={{ pointerEvents: 'none' }}
                />
              );
            })()}
        </svg>

        {/* Edge labels */}
        {ws.edges.map((edge) => {
          if (!edge.label) return null;
          const source = ws.nodes.find((n) => n.id === edge.source);
          const target = ws.nodes.find((n) => n.id === edge.target);
          if (!source || !target) return null;
          const { midX, midY } = edgePath(source, target);
          return (
            <button
              key={`label-${edge.id}`}
              type="button"
              data-ui="true"
              aria-label={`${t('برچسب اتصال', 'Connection label')}: ${edge.label}`}
              onClick={() => {
                setSelectedEdgeId(edge.id);
                setSelectedIds([]);
              }}
              className="absolute z-[3] text-[11px] font-black px-2 py-0.5 rounded-full whitespace-nowrap"
              style={{
                left: midX,
                top: midY,
                transform: 'translate(-50%, -50%)',
                backgroundColor: C.panel,
                color: selectedEdgeId === edge.id ? '#3B82F6' : C.text,
                border: `1px solid ${selectedEdgeId === edge.id ? '#3B82F6' : C.panelBorder}`
              }}
            >
              {edge.label}
            </button>
          );
        })}

        {ws.nodes.map(renderNode)}

        {boxRect && (
          <div
            className="absolute z-[8] rounded-lg pointer-events-none"
            style={{
              left: Math.min(boxRect.x1, boxRect.x2),
              top: Math.min(boxRect.y1, boxRect.y2),
              width: Math.abs(boxRect.x2 - boxRect.x1),
              height: Math.abs(boxRect.y2 - boxRect.y1),
              backgroundColor: 'rgba(59,130,246,0.14)',
              border: '1.5px dashed #3B82F6'
            }}
          />
        )}
      </div>

      {/* Toolbar */}
      <div
        data-ui="true"
        className={`absolute z-20 inset-x-3 flex items-center gap-1.5 rounded-2xl px-2 py-2 overflow-x-auto ${
          fullscreen ? 'top-[max(0.75rem,env(safe-area-inset-top))]' : 'top-3'
        }`}
        style={panelStyle}
      >
        <ToolButton
          label={fullscreen ? t('خروج از تمام‌صفحه', 'Exit fullscreen') : t('بازگشت', 'Back')}
          onClick={() => (fullscreen ? setFullscreen(false) : onBack())}
        >
          <ChevronDown className={`w-5 h-5 ${isEn ? 'rotate-90' : '-rotate-90'}`} />
        </ToolButton>
        <div className="min-w-0 px-1 shrink-0">
          <div className="text-sm font-black leading-4 flex items-center gap-1.5 max-w-[38vw]">
            <Workflow className="w-4 h-4 text-[#60A5FA] shrink-0" />
            <span className="truncate">
              {title || t('نقشه راه', 'Roadmap')}
            </span>
          </div>
          <div className="hidden min-[420px]:block text-[10px] font-bold tabular-nums" style={{ color: C.dim }}>
            {ws.nodes.length} {t('گره', 'nodes')} • {ws.edges.length}{' '}
            {t('اتصال', 'links')} • {overallProgress}٪
          </div>
        </div>
        <div className="ms-auto flex items-center gap-1.5 shrink-0">
          <ToolButton
            label={t('بازگشت (Undo)', 'Undo')}
            disabled={historyRef.current.past.length === 0 || locked}
            onClick={undo}
          >
            <Undo2 className="w-[18px] h-[18px]" />
          </ToolButton>
          <ToolButton
            label={t('انجام دوباره (Redo)', 'Redo')}
            disabled={historyRef.current.future.length === 0 || locked}
            onClick={redo}
          >
            <Redo2 className="w-[18px] h-[18px]" />
          </ToolButton>
          <ToolButton
            label={
              theme === 'dark'
                ? t('حالت روشن بوم', 'Light canvas')
                : t('حالت تاریک بوم', 'Dark canvas')
            }
            onClick={toggleTheme}
          >
            {theme === 'dark' ? (
              <Sun className="w-[18px] h-[18px]" />
            ) : (
              <Moon className="w-[18px] h-[18px]" />
            )}
          </ToolButton>
        </div>
      </div>

      {/* Canvas controls */}
      <div
        data-ui="true"
        className={`absolute z-20 left-3 flex flex-col gap-1.5 rounded-2xl p-1.5 ${
          fullscreen
            ? 'bottom-[max(0.75rem,env(safe-area-inset-bottom))]'
            : 'bottom-3'
        }`}
        style={panelStyle}
      >
        <ToolButton label={t('تنظیم دید (Fit)', 'Fit to view')} onClick={() => fitView()}>
          <Scan className="w-[18px] h-[18px]" />
        </ToolButton>
        <ToolButton
          label={t('مرتب‌سازی خودکار', 'Auto-layout')}
          disabled={locked || ws.nodes.length === 0}
          onClick={autoLayout}
        >
          <LayoutGrid className="w-[18px] h-[18px]" />
        </ToolButton>
        <ToolButton
          label={
            boxMode
              ? t('حالت انتخاب گروهی روشن است', 'Box selection on')
              : t('انتخاب گروهی با کشیدن', 'Box selection')
          }
          active={boxMode}
          onClick={() => setBoxMode((v) => !v)}
        >
          <BoxSelect className="w-[18px] h-[18px]" />
        </ToolButton>
        <ToolButton
          label={locked ? t('باز کردن قفل بوم', 'Unlock canvas') : t('قفل کردن بوم', 'Lock canvas')}
          active={locked}
          onClick={() => {
            setLocked((v) => !v);
            setDeleteMenuId(null);
            cancelLongPress();
          }}
        >
          {locked ? (
            <Lock className="w-[18px] h-[18px]" />
          ) : (
            <LockOpen className="w-[18px] h-[18px]" />
          )}
        </ToolButton>
        <ToolButton
          label={fullscreen ? t('خروج از تمام‌صفحه', 'Exit fullscreen') : t('تمام‌صفحه', 'Fullscreen')}
          onClick={() => setFullscreen((v) => !v)}
        >
          {fullscreen ? (
            <Minimize2 className="w-[18px] h-[18px]" />
          ) : (
            <Maximize2 className="w-[18px] h-[18px]" />
          )}
        </ToolButton>
      </div>

      {renderPalette()}
      {renderInspector()}

      {/* Selected edge: one tap on the rope opens this panel right on
          it, with a big labelled delete button. */}
      {selectedEdge &&
        (() => {
          const source = ws.nodes.find((n) => n.id === selectedEdge.source);
          const target = ws.nodes.find((n) => n.id === selectedEdge.target);
          if (!source || !target) return null;
          const { midX, midY } = edgePath(source, target);
          const sx = clamp(
            midX * viewport.zoom + viewport.x,
            130,
            Math.max(130, canvasSize.w - 130)
          );
          const sy = clamp(
            midY * viewport.zoom + viewport.y,
            130,
            Math.max(130, canvasSize.h - 90)
          );
          return (
            <div
              data-ui="true"
              className="absolute z-30 w-[260px] rounded-2xl p-2.5"
              style={{
                ...panelStyle,
                left: sx,
                top: sy,
                transform: 'translate(-50%, -50%)'
              }}
            >
              <label
                className="block text-[11px] font-black mb-1.5 px-0.5"
                style={{ color: C.dim }}
                htmlFor="rm-edge-label"
              >
                {t('برچسب اتصال', 'Connection label')}
              </label>
              <div className="flex gap-1.5">
                <input
                  id="rm-edge-label"
                  type="text"
                  value={edgeLabelDraft}
                  maxLength={120}
                  disabled={locked}
                  onChange={(e) => {
                    setEdgeLabelDraft(e.target.value);
                    const current = wsRef.current;
                    commit(
                      current.nodes,
                      current.edges.map((edge) =>
                        edge.id === selectedEdge.id
                          ? { ...edge, label: e.target.value }
                          : edge
                      ),
                      { coalesceKey: `edge-label:${selectedEdge.id}` }
                    );
                  }}
                  placeholder={t('مثلاً: پیش‌نیاز', 'e.g. prerequisite')}
                  className="flex-1 min-w-0 rounded-lg px-2.5 py-2 text-sm font-bold outline-none"
                  style={inputStyle}
                />
                <button
                  type="button"
                  aria-label={t('بستن', 'Close')}
                  onClick={() => setSelectedEdgeId(null)}
                  className="w-10 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: C.input, color: C.text }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                disabled={locked}
                aria-label={t('حذف اتصال', 'Delete connection')}
                onClick={() => {
                  commit(
                    wsRef.current.nodes,
                    wsRef.current.edges.filter(
                      (edge) => edge.id !== selectedEdge.id
                    )
                  );
                  setSelectedEdgeId(null);
                }}
                className="mt-2 w-full rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-black px-4 py-3 flex items-center justify-center gap-1.5 shadow-lg shadow-red-900/40 active:scale-[0.98] transition disabled:opacity-40"
              >
                <Trash2 className="w-[18px] h-[18px]" />
                {t('حذف اتصال', 'Delete connection')}
              </button>
            </div>
          );
        })()}

      {/* Multi-selection bar */}
      {selectedIds.length > 1 && (
        <div
          data-ui="true"
          className="absolute z-20 bottom-[118px] min-[420px]:bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-2xl px-2 py-2"
          style={panelStyle}
        >
          <span className="text-xs font-black px-1.5 tabular-nums whitespace-nowrap">
            {selectedIds.length} {t('گره', 'nodes')}
          </span>
          <ToolButton label={t('کپی گروهی', 'Copy selection')} onClick={copySelection}>
            <Copy className="w-[18px] h-[18px]" />
          </ToolButton>
          <ToolButton
            label={t('تکثیر گروهی', 'Duplicate selection')}
            disabled={locked}
            onClick={() => duplicateSelection()}
          >
            <Plus className="w-[18px] h-[18px]" />
          </ToolButton>
          <ToolButton
            label={t('حذف گروهی', 'Delete selection')}
            disabled={locked}
            onClick={() => deleteSelection()}
          >
            <Trash2 className="w-[18px] h-[18px] text-red-500" />
          </ToolButton>
          <ToolButton
            label={t('لغو انتخاب', 'Clear selection')}
            onClick={() => setSelectedIds([])}
          >
            <X className="w-[18px] h-[18px]" />
          </ToolButton>
        </div>
      )}

      {/* Empty state */}
      {ws.nodes.length === 0 && !palette && (
        <div className="absolute z-10 inset-0 flex items-center justify-center py-6 pr-4 pl-[84px] pointer-events-none">
          <div
            data-ui="true"
            className="pointer-events-auto max-w-[340px] w-full rounded-3xl p-6 text-center"
            style={panelStyle}
          >
            <span className="mx-auto w-14 h-14 rounded-2xl bg-[#1D4ED8]/15 text-[#60A5FA] flex items-center justify-center">
              <Workflow className="w-7 h-7" />
            </span>
            <h3 className="mt-3 text-base font-black">
              {t('نقشه راهت را بساز', 'Build your roadmap')}
            </h3>
            <p className="mt-1.5 text-xs font-bold leading-6" style={{ color: C.dim }}>
              {t(
                'هدف‌ها، تسک‌ها و عادت‌ها را به‌صورت گره اضافه کن؛ از + هر دو طرف هر گره می‌توانی گره قبلی یا بعدی بسازی و با کشیدن از پورت‌ها هم وصلشان کنی.',
                'Add goals, tasks and habits as nodes; use the + on either side of a node to add a previous or next node, or drag from the ports to connect them.'
              )}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setPalette({ mode: 'add', fromId: null, at: null });
                  setPaletteQuery('');
                }}
                className="flex-1 rounded-xl bg-[#1D4ED8] hover:bg-[#2563EB] text-white text-sm font-black px-3 py-3 flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                {t('افزودن گره', 'Add node')}
              </button>
            </div>
            <p
              className="mt-3 text-[10px] font-bold flex items-center justify-center gap-1"
              style={{ color: C.dim }}
            >
              <Hand className="w-3.5 h-3.5" />
              {t(
                'بوم را بکشید تا جابه‌جا شود؛ با دو انگشت یا چرخ موس زوم کنید.',
                'Drag to pan; pinch or scroll to zoom.'
              )}
            </p>
          </div>
        </div>
      )}

      {/* Long-press delete option: floats above the held node (screen
          space, clamped inside the canvas so it is always tappable);
          tapping it deletes that node, tapping elsewhere dismisses. */}
      {deleteMenuId &&
        !locked &&
        (() => {
          const node = ws.nodes.find((n) => n.id === deleteMenuId);
          if (!node) return null;
          const sx = clamp(
            (node.position.x + roadmapNodeWidth(node) / 2) * viewport.zoom +
              viewport.x,
            96,
            Math.max(96, canvasSize.w - 96)
          );
          const sy = clamp(
            node.position.y * viewport.zoom + viewport.y - 12,
            128,
            Math.max(128, canvasSize.h - 24)
          );
          return (
            <button
              type="button"
              data-ui="true"
              aria-label={`${t('حذف گره', 'Delete node')}: ${node.title || t('بدون عنوان', 'Untitled')}`}
              onClick={() => deleteSelection([node.id])}
              className="rm-delete-pop absolute z-40 flex items-center gap-1.5 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-black px-5 py-3 shadow-2xl shadow-red-900/50 active:scale-95 transition whitespace-nowrap"
              style={{
                left: sx,
                top: sy,
                transform: 'translate(-50%, -100%)'
              }}
            >
              <Trash2 className="w-[18px] h-[18px]" />
              {t('حذف گره', 'Delete node')}
            </button>
          );
        })()}

      {notice && (
        <div
          data-ui="true"
          role="status"
          className="absolute z-40 bottom-[118px] min-[420px]:bottom-[118px] left-1/2 -translate-x-1/2 rounded-full px-4 py-2.5 text-xs font-black whitespace-nowrap max-w-[92%] overflow-hidden text-ellipsis"
          style={panelStyle}
        >
          {notice}
        </div>
      )}

      {/* keep history tick referenced so undo/redo buttons refresh */}
      <span className="hidden">{histTick}</span>
    </div>
  );

  if (fullscreen) return createPortal(canvas, document.body);
  // Full-bleed breakout from the app's narrow column, RTL-safe: equal
  // negative inline margins center the wide canvas on the viewport.
  return (
    <div
      style={{
        width: 'min(1400px, calc(100vw - 24px))',
        marginInline: 'calc(50% - min(700px, 50vw - 12px))'
      }}
    >
      {canvas}
    </div>
  );
}
