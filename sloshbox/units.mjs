// Keep the original Sloshbox cell size; extend the grid sideways for Waterline.
export const METRES_PER_CELL=.025;
export const EARTH_GRAVITY=9.81;
export const GRID_WIDTH=480,GRID_HEIGHT=94;
export const TANK_WIDTH_METRES=GRID_WIDTH*METRES_PER_CELL;
export const GRAVITY_CELLS=EARTH_GRAVITY/METRES_PER_CELL;
export const PHYSICAL_STEP=1/60;
export const MAX_SUBSTEP=1/120;
export const CFL_TARGET=.65;
export const DRAG_PER_SECOND=.32;
export const SPEED_LIMIT_MPS=8;
// Match the former shape's Froude number, not its arbitrary seconds.
export const INITIAL_MOTION_SCALE=Math.sqrt(EARTH_GRAVITY/(30*(4/192)));
export const metres=cells=>cells*METRES_PER_CELL;
export const cells=metres=>metres/METRES_PER_CELL;
