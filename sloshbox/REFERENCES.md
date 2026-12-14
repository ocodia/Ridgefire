# References and scope

- Yongning Zhu and Robert Bridson, *Animating Sand as a Fluid* (2005), section 4: https://www.cs.ubc.ca/~rbridson/docs/zhu-siggraph05-sandfluid.pdf — particles carry material and motion, a staggered grid handles pressure and boundaries.
- Matthias Müller, *Ten Minute Physics, 18: FLIP Fluid* (2022): https://matthias-research.github.io/pages/tenMinutePhysics/18-flip.html and https://github.com/matthias-research/pages/blob/master/tenMinutePhysics/18-flip.html — practical JavaScript reference for weighted MAC transfers, PIC/FLIP blending, particle separation and free surfaces. MIT notice is preserved in LICENSE-reference.txt.

This is a separate implementation with a warm-started, MIC(0)-preconditioned conjugate-gradient pressure solve, typed arrays, stationary slope boundaries, deterministic presets, and independent midpoint-advected passive dye tracers. No reference UI, moving obstacle, heat, or vapour implementation is copied into this milestone. No package or build step is needed.
