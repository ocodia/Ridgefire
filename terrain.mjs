// Gameplay tuning in cells and seconds. Intake is parcels per wet contact
// per second, span is the unsupported reach from either lip of a cut.
// Dig and impact scale excavation time and crater size relative to bare soil.
export const SOIL=1,ROCK=11,CLAY=12,SAND=13,GRAVEL=14,TOPSOIL=15,TURF=16,SILT=17;
export const terrainTypes={
  [SOIL]:   {intake:.19, erosion:.26, span:7, dig:1,   impact:1,   rebound:1,   chips:1, grip:1},
  [ROCK]:   {intake:.01, erosion:0,   span:Infinity, dig:Infinity, impact:.55, rebound:1.28, chips:5, grip:1},
  [CLAY]:   {intake:.05, erosion:.09, span:10,dig:1.5, impact:.79, rebound:.89, chips:2, grip:.95},
  [SAND]:   {intake:.52, erosion:.95, span:1, dig:.68, impact:1.18,rebound:.48, chips:1, grip:.84},
  [GRAVEL]: {intake:.65, erosion:.55, span:2, dig:.92, impact:1.07,rebound:.76, chips:1, grip:.91},
  [TOPSOIL]:{intake:.34, erosion:.42, span:4, dig:.8,  impact:1.09,rebound:.78, chips:1, grip:1},
  [TURF]:   {intake:.28, erosion:.15, span:6, dig:.95, impact:.96, rebound:.9,  chips:1, grip:1},
  [SILT]:   {intake:.12, erosion:.8,  span:3, dig:.82, impact:1.08,rebound:.58, chips:1, grip:.87}
};
export const natural=mat=>terrainTypes[mat]!==undefined;
export const maxImpact=Math.max(...Object.values(terrainTypes).map(type=>type.impact));
