// Mouse and keyboard, and nothing else: pointer positions in playfield coordinates, the
// active tool, drag-to-place for beams/ropes/springs, grab-and-fling for any part, and the
// keyboard shortcuts. main.js reads the actions this collects each frame.
export const ACTION_PAUSE = 1;
export const ACTION_CLEAR = 2;
export const ACTION_RELEASE = 4;
export const ACTION_SAVE = 8;
export const ACTION_LOAD = 16;

export const TOOLS = ['grab', 'block', 'beam', 'ball', 'wheel', 'rope', 'spring', 'tnt', 'pin', 'weld', 'erase'];

const TOOL_KEYS = {
  '1': 'grab', '2': 'block', '3': 'beam', '4': 'ball', '5': 'wheel',
  '6': 'rope', '7': 'spring', '8': 'tnt', '9': 'pin', '0': 'weld', x: 'erase',
};

export function createInput(canvas, toField) {
  const mouse = { x: 0, y: 0, field: { x: 0, y: 0 }, inField: false, down: false };
  const state = {
    tool: 'grab',
    drag: null, // {x, y} in field coords where a drag-to-place started
    dragReleased: false, // set on pointerup; main.js places the part, then clears both
    grabbed: null, // the particle the mouse is holding
    actions: 0,
    justPlaced: false,
  };

  function updateMouse(event) {
    mouse.x = event.clientX;
    mouse.y = event.clientY;
    mouse.field = toField(event.clientX, event.clientY);
    mouse.inField = mouse.field.x >= 0 && mouse.field.x <= 1280 && mouse.field.y >= 0 && mouse.field.y <= 720;
  }

  function onPointerDown(event) {
    updateMouse(event);
    mouse.down = true;
    if (!mouse.inField) return;
    const f = mouse.field;
    if (state.tool === 'beam' || state.tool === 'rope' || state.tool === 'spring') {
      state.drag = { x: f.x, y: f.y };
    }
    state.justPlaced = true;
  }

  function onPointerMove(event) {
    updateMouse(event);
  }

  function onPointerUp(event) {
    updateMouse(event);
    mouse.down = false;
    // Keep the drag start around so main.js can place the part at the release point.
    if (state.drag) state.dragReleased = true;
  }

  function onKeyDown(event) {
    const key = event.key.toLowerCase();
    if (TOOL_KEYS[key]) {
      state.tool = TOOL_KEYS[key];
      event.preventDefault();
      return;
    }
    if (key === ' ' || key === 'p') {
      state.actions |= ACTION_PAUSE;
      event.preventDefault();
    } else if (key === 'c') {
      state.actions |= ACTION_CLEAR;
    } else if (key === 'r') {
      state.actions |= ACTION_RELEASE;
    } else if (key === 's' && (event.ctrlKey || event.metaKey)) {
      state.actions |= ACTION_SAVE;
      event.preventDefault();
    } else if (key === 'l' && (event.ctrlKey || event.metaKey)) {
      state.actions |= ACTION_LOAD;
      event.preventDefault();
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKeyDown);

  function takeActions() {
    const actions = state.actions;
    state.actions = 0;
    return actions;
  }

  /** The tool's click, consumed once by main.js each frame. */
  function takeClick() {
    if (!state.justPlaced) return null;
    state.justPlaced = false;
    if (!mouse.inField) return null;
    return { ...mouse.field };
  }

  return {
    mouse, state,
    takeActions, takeClick,
    setTool(tool) { state.tool = tool; },
  };
}
