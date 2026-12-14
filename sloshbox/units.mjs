// The full computational width, including its one-cell boundary, is 4 metres.
export const TANK_WIDTH_METRES=4;
export const EARTH_GRAVITY=9.81;
export const GRID_WIDTH=160,GRID_HEIGHT=94;
export const METRES_PER_CELL=TANK_WIDTH_METRES/GRID_WIDTH;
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
