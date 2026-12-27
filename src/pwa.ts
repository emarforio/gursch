/** How often a page that is left open looks for a new version, such as the live view on a TV. */
const CHECK_EVERY_MS = 30 * 60_000
/** Coming back to the page can cause several events at once, and people switch windows a lot. */
const CHECK_AT_MOST_EVERY_MS = 30_000

/**
 * Registers the service worker and keeps the app current. A new version takes
 * over as soon as it has been downloaded (skipWaiting and clientsClaim in
 * vite.config.ts), and the page is then reloaded so the new UI shows straight
 * away instead of on the launch after. Scores entered but not yet saved are
 * lost in that reload; updates are rare enough for that to be acceptable.
 *
 * This does not use the plugin's own `registerSW`. That one goes by whether the
 * page is controlled by a service worker, which it is not after a forced
 * reload, and then never reloads for an update.
 */
export async function keepUpToDate() {
  // The development server has no service worker.
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const workers = navigator.serviceWorker

  // Nothing is out of date when the very first service worker takes over. Every one after that is a new version.
  let first = false
  let reloading = false
  workers.addEventListener('controllerchange', () => {
    if (first) {
      first = false
      return
    }
    if (reloading) return
    reloading = true
    window.location.reload()
  })

  try {
    first = !workers.controller && !(await workers.getRegistration())?.active
    const registration = await workers.register('/sw.js')

    let checked = 0
    const check = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - checked < CHECK_AT_MOST_EVERY_MS) return
      checked = Date.now()
      registration.update().catch(() => {
        // No connection after all, so the next event may try again.
        checked = 0
      })
    }
    // On launch. The browser's own check after a page load can come late or not at all.
    check()
    // A phone keeps the app open in the background for days, so launching is often only a return to view.
    document.addEventListener('visibilitychange', check)
    // On a computer the page can stay in view behind another window.
    window.addEventListener('focus', check)
    window.addEventListener('online', check)
    setInterval(check, CHECK_EVERY_MS)
  } catch {
    // Service workers are blocked, as in some private windows. The app then always comes from the network.
  }
}
