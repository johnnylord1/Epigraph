/*
 * What the launch screen, the shell and setup tell each other while setup opens for the first time.
 * The launch screen (App) covers the shell that mounts setup (Layout, FirstRun), and the effects
 * that would freeze the first steps are drawn while something covers or fills the screen
 * (FirstRunEffectWarmup).
 */
export const firstRunLaunch = $state({
  /** The launch screen is still in front: setup waits, so its entrance is not played behind it. */
  covered: false,
  /** The app is still asking its server whether it already holds data; setup has nothing to show until then. */
  checking: false,
  /** The effects that would freeze the welcome and the first step were drawn; the launch screen may leave. */
  drawn: false,
  /** The welcome is on screen: little moves there once it settled, so the rest is drawn then. */
  welcome: false,
});
