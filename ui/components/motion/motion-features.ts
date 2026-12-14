import { domAnimation } from "motion/react";

// Animations only (opacity / transform tweens, enter and exit). No layout, drag or pan code:
// nothing here moves the layout. Loaded as a separate chunk by MotionProvider.
export default domAnimation;
